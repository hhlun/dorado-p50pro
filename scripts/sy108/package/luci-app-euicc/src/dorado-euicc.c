/* SPDX-License-Identifier: GPL-2.0-only */
/* eSIM card manager behind the web page, run by rpcd as an executable plugin.
 *
 * The work on the card is done by lpac (AGPL-3.0, a separate program, unmodified).
 * lpac asks for card exchanges on its standard output and reads the answers from its
 * standard input; this program carries them to udx-cellulard, which owns the modem.
 * lpac talks to the operator's server itself. What the operator sends is encrypted
 * and signed for the chip, so nothing here has to be trusted with it. */
#define _GNU_SOURCE
#include <errno.h>
#include <fcntl.h>
#include <json-c/json.h>
#include <libubox/blobmsg_json.h>
#include <libubus.h>
#include <math.h>
#include <netinet/in.h>
#include <poll.h>
#include <signal.h>
#include <stdarg.h>
#include <stdbool.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/file.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/wait.h>
#include <time.h>
#include <unistd.h>

#ifndef LPAC
#define LPAC "/usr/lib/lpac"
#endif
#define RUN "/var/run/dorado-euicc"
#define STATE RUN "/job.json"   /* the download the page is watching */
#define ANSWER RUN "/answer"    /* "y" or "n" to the preview */
#define LOCK RUN "/lock"	/* the card has one user at a time */
#define WANTED RUN "/wanted"     /* somebody waits while operators are being told */
/* Where "ssh -R 10800" from a computer lends its network, as a SOCKS proxy */
#define LENT_PORT 10800
#define ISD_R "A0000005591010FFFFFFFF8900000100"

#define STRING_(x) #x
#define STRING(x) STRING_(x)

typedef struct json_object J;

static struct ubus_context *bus;
static uint32_t cellular;
static char failure[256];
static J *job; /* what STATE holds, only in the download process */
static unsigned exchanges;
static bool yielding;	/* telling the operators: give the card up when asked */
static bool refused; /* the modem or the card said no, as opposed to no answer at all */

static double now(void)
{
	struct timespec t;
	clock_gettime(CLOCK_MONOTONIC, &t);
	return (double)t.tv_sec + (double)t.tv_nsec / 1e9;
}

static bool fail(const char *format, ...)
{
	va_list args;
	va_start(args, format);
	vsnprintf(failure, sizeof(failure), format, args);
	va_end(args);
	return false;
}

static const char *text(J *o, const char *key)
{
	J *v = json_object_object_get(o, key);
	return json_object_is_type(v, json_type_string) ? json_object_get_string(v) : NULL;
}

static void put(J *o, const char *key, const char *value)
{
	json_object_object_add(o, key, value ? json_object_new_string(value) : NULL);
}

/* ---------- the cellular service ---------- */

static void received(struct ubus_request *request, int type, struct blob_attr *message)
{
	J **out = request->priv;
	(void)type;
	char *s = message ? blobmsg_format_json(message, true) : NULL;
	json_object_put(*out);
	*out = s ? json_tokener_parse(s) : NULL;
	free(s);
}

static J *call(const char *method, J *args)
{
	struct blob_buf b = {0};
	J *out = NULL;
	blob_buf_init(&b, 0);
	if (args)
		blobmsg_add_json_from_string(&b, json_object_to_json_string(args));
	int rc = ubus_invoke(bus, cellular, method, b.head, received, &out, 10000);
	blob_buf_free(&b);
	if (rc || !out) {
		json_object_put(out);
		fail("cellular: %s", ubus_strerror(rc));
		return NULL;
	}
	return out;
}

/* Runs one operation to its end. Takes args. */
static J *operate(const char *method, J *args)
{
	double end = now() + 90;
	J *reply = NULL, *result = NULL;
	refused = false;
	for (;;) {
		reply = call(method, args);
		if (!reply || !json_object_get_boolean(json_object_object_get(reply, "busy")) ||
		    now() > end)
			break;
		json_object_put(reply);
		usleep(100000);
	}
	json_object_put(args);
	if (!reply)
		return NULL;
	if (!json_object_get_boolean(json_object_object_get(reply, "accepted"))) {
		const char *why = text(reply, "error");
		fail("cellular: %s", why ? why : "refused");
		json_object_put(reply);
		return NULL;
	}
	J *ref = json_object_new_object();
	json_object_object_add(ref, "id",
			       json_object_get(json_object_object_get(reply, "operation_id")));
	put(ref, "boot_id", text(reply, "boot_id"));
	put(ref, "broker_id", text(reply, "broker_id"));
	json_object_put(reply);
	for (unsigned wait = 3000; now() < end; wait = wait < 50000 ? wait * 5 / 4 : wait) {
		usleep(wait);
		J *row = call("operation_status", ref);
		const char *state = text(row, "state");
		if (state && (!strcmp(state, "queued") || !strcmp(state, "running"))) {
			json_object_put(row);
			continue;
		}
		if (state && !strcmp(state, "complete"))
			result = json_object_get(json_object_object_get(row, "result"));
		else if (row) {
			refused = state && !strcmp(state, "failed");
			fail("cellular: %s", text(row, "error") ? text(row, "error") : "lost");
		}
		json_object_put(row);
		break;
	}
	json_object_put(ref);
	return result;
}

/* ---------- the way to the operator ---------- */

/* Whether a computer lends its network right now. The answer comes from ssh on the
 * computer, so an open port that nobody serves any more does not count. */
static bool lent(void)
{
	struct sockaddr_in to = {.sin_family = AF_INET,
				 .sin_port = htons(LENT_PORT),
				 .sin_addr.s_addr = htonl(INADDR_LOOPBACK)};
	struct timeval limit = {.tv_sec = 3};
	char reply[2];
	int fd = socket(AF_INET, SOCK_STREAM | SOCK_CLOEXEC, 0);
	if (fd < 0)
		return false;
	setsockopt(fd, SOL_SOCKET, SO_RCVTIMEO, &limit, sizeof(limit));
	setsockopt(fd, SOL_SOCKET, SO_SNDTIMEO, &limit, sizeof(limit));
	bool ok = !connect(fd, (struct sockaddr *)&to, sizeof(to)) &&
		  send(fd, "\5\1\0", 3, MSG_NOSIGNAL) == 3 &&
		  recv(fd, reply, 2, MSG_WAITALL) == 2 && reply[0] == 5 && !reply[1];
	close(fd);
	return ok;
}

/* Whether there is a default route, IPv4 or IPv6. */
static bool online(void)
{
	char line[256], name[64];
	unsigned to, gateway, flags, mask, prefix;
	bool found = false;
	FILE *f = fopen("/proc/net/route", "r");
	while (f && !found && fgets(line, sizeof(line), f))
		found = sscanf(line, "%63s %x %x %x %*s %*s %*s %x", name, &to, &gateway, &flags,
			       &mask) == 5 &&
			!to && !mask && (flags & 1) && !(flags & 0x200);
	if (f)
		fclose(f);
	f = found ? NULL : fopen("/proc/net/ipv6_route", "r");
	while (f && !found && fgets(line, sizeof(line), f))
		found = sscanf(line, "%32s %x %*s %*s %*s %*s %*s %*s %x", name, &prefix, &flags) == 3 &&
			!prefix && strspn(name, "0") == 32 && (flags & 1) && !(flags & 0x200);
	if (f)
		fclose(f);
	return found;
}

/* ---------- lpac ---------- */

static void send_line(int fd, int code, const char *data)
{
	char line[1400];
	int n = data ? snprintf(line, sizeof(line),
				"{\"type\":\"apdu\",\"payload\":{\"ecode\":%d,\"data\":\"%s\"}}\n",
				code, data)
		     : snprintf(line, sizeof(line),
				"{\"type\":\"apdu\",\"payload\":{\"ecode\":%d}}\n", code);
	if (n > 0 && (size_t)n < sizeof(line) && write(fd, line, (size_t)n) < 0)
		return;
}

static J *one(const char *key, const char *value)
{
	J *o = json_object_new_object();
	for (const char *p = value; *p; p++)
		if (!strchr("0123456789abcdefABCDEF", *p))
			value = "";
	char *upper = strdup(value);
	for (char *p = upper; *p; p++)
		if (*p >= 'a')
			*p = (char)(*p - 32);
	put(o, key, upper);
	free(upper);
	return o;
}

static void exchange(int fd, J *payload)
{
	const char *func = text(payload, "func"), *param = text(payload, "param");
	J *result = NULL;
	if (!func)
		return;
	if (!strcmp(func, "transmit")) {
		result = operate("sim_apdu", one("apdu", param ? param : ""));
		exchanges++;
		send_line(fd, result ? 0 : -1, text(result, "data"));
	} else if (!strcmp(func, "logic_channel_open")) {
		result = operate("sim_channel_open", one("aid", param ? param : ""));
		send_line(fd, result ? json_object_get_int(json_object_object_get(result, "channel"))
				     : -1,
			  NULL);
	} else if (!strcmp(func, "logic_channel_close")) {
		result = operate("sim_channel_close", NULL);
		send_line(fd, 0, NULL);
	} else
		send_line(fd, 0, NULL);
	json_object_put(result);
}

static void save_job(void)
{
	if (job)
		json_object_to_file_ext(STATE ".new", job, JSON_C_TO_STRING_PLAIN),
		    rename(STATE ".new", STATE);
}

static void advance(const char *step)
{
	static const struct {
		const char *name;
		int step, percent;
	} steps[] = {{"es10b_get_euicc_challenge_and_info", 0, 5},
		     {"es9p_initiate_authentication", 0, 10},
		     {"es10b_authenticate_server", 1, 20},
		     {"es9p_authenticate_client", 1, 30},
		     {"es10b_prepare_download", 2, 40},
		     {"es9p_get_bound_profile_package", 2, 45},
		     {"es10b_load_bound_profile_package", 3, 50}};
	for (size_t i = 0; i < sizeof(steps) / sizeof(*steps); i++)
		if (!strcmp(step, steps[i].name)) {
			exchanges = 0;
			json_object_object_add(job, "step", json_object_new_int(steps[i].step));
			json_object_object_add(job, "percent",
					       json_object_new_int(steps[i].percent));
			save_job();
		}
}

/* The size is not known beforehand, so the bar slows down towards the end. */
static void creep(void)
{
	if (json_object_get_int(json_object_object_get(job, "step")) != 3 || exchanges % 5)
		return;
	json_object_object_add(job, "percent",
			       json_object_new_int(50 + (int)(48 * (1 - exp(-(double)exchanges / 200)))));
	save_job();
}

/* The page shows whose number this is and asks. No answer within five minutes is no. */
static bool confirmed(void)
{
	unlink(ANSWER);
	put(job, "state", "confirm");
	save_job();
	bool yes = false;
	for (double end = now() + 300; now() < end; usleep(200000)) {
		FILE *f = fopen(ANSWER, "r");
		if (!f)
			continue;
		yes = fgetc(f) == 'y';
		fclose(f);
		break;
	}
	put(job, "state", yes ? "running" : "cancelled");
	save_job();
	unlink(ANSWER);
	return yes;
}

/* Returns the data of a successful run (possibly null as *data), or false. */
static bool lpac(J **data, unsigned seconds, const char *const *args)
{
	int in[2], out[2];
	if (data)
		*data = NULL;
	/* Somebody who lends a network wants it used, even next to a mobile one. */
	bool proxy = (!strcmp(args[1], "download") || !strcmp(args[1], "process")) && lent();
	if (pipe2(in, O_CLOEXEC) || pipe2(out, O_CLOEXEC))
		return fail("system: %s", strerror(errno));
	pid_t pid = fork();
	if (pid < 0)
		return fail("system: %s", strerror(errno));
	if (!pid) {
		const char *argv[10] = {"lpac"};
		for (size_t i = 0; args[i] && i < 8; i++)
			argv[i + 1] = args[i];
		dup2(in[0], 0);
		dup2(out[1], 1);
		setenv("LPAC_APDU", "stdio", 1);
		setenv("LPAC_HTTP", "curl", 1);
		if (proxy) /* names are looked up on the computer, too */
			setenv("ALL_PROXY", "socks5h://127.0.0.1:" STRING(LENT_PORT), 1);
		signal(SIGPIPE, SIG_DFL);
		execv(LPAC, (char *const *)argv);
		_exit(127);
	}
	close(in[0]);
	close(out[1]);
	/* A profile icon makes the longest line. */
	static char line[65536];
	size_t used = 0;
	bool done = false, ok = false;
	double end = now() + seconds;
	fail("lpac: no result");
	while (!done && now() < end) {
		char *stop = memchr(line, '\n', used);
		if (!stop) {
			if (yielding && !access(WANTED, F_OK))
				break;
			struct pollfd p = {out[0], POLLIN, 0};
			if (poll(&p, 1, 200) <= 0)
				continue;
			if (used == sizeof(line))
				break;
			ssize_t n = read(out[0], line + used, sizeof(line) - used);
			if (n <= 0)
				break;
			used += (size_t)n;
			continue;
		}
		*stop = 0;
		J *row = json_tokener_parse(line), *payload = json_object_object_get(row, "payload");
		const char *type = text(row, "type");
		if (!type || !payload)
			;
		else if (!strcmp(type, "apdu")) {
			exchange(in[1], payload);
			if (job)
				creep();
		} else if (!strcmp(type, "progress") && job) {
			const char *message = text(payload, "message");
			J *detail = json_object_object_get(payload, "data");
			if (message &&
			    /* spelt like this in lpac 2.3.0 */
			    (!strcmp(message, "es8p_meatadata_parse") ||
			     !strcmp(message, "es8p_metadata_parse"))) {
				json_object_object_add(job, "profile", json_object_get(detail));
			} else if (message && !strcmp(message, "preview")) {
				double asked = now();
				if (write(in[1], confirmed() ? "y\n" : "n\n", 2) < 0)
					break;
				end += now() - asked;
			} else if (message)
				advance(message);
		} else if (!strcmp(type, "lpa")) {
			done = true;
			ok = json_object_get_int(json_object_object_get(payload, "code")) == 0;
			J *detail = json_object_object_get(payload, "data");
			if (ok && data)
				*data = json_object_get(detail);
			if (!ok && strncmp(failure, "cellular: ", 10))
				fail("%s: %s", text(payload, "message") ? text(payload, "message") : "lpac",
				     json_object_is_type(detail, json_type_string)
					 ? json_object_get_string(detail)
					 : "");
		}
		json_object_put(row);
		used -= (size_t)(stop + 1 - line);
		memmove(line, stop + 1, used);
	}
	close(out[0]);
	close(in[1]);
	if (!done)
		kill(pid, SIGKILL);
	while (waitpid(pid, NULL, 0) < 0 && errno == EINTR)
		;
	if (!done)
		/* It may have died with the channel to the card still open. */
		json_object_put(operate("sim_channel_close", NULL));
	return ok;
}

#define RUN_LPAC(data, seconds, ...) lpac(data, seconds, (const char *const[]){__VA_ARGS__, NULL})

/* ---------- what the page asks for ---------- */

static bool digits(const char *s, size_t minimum, size_t maximum)
{
	size_t n = s ? strlen(s) : 0;
	return n >= minimum && n <= maximum && strspn(s, "0123456789") == n;
}

static int lock_card(bool wait)
{
	mkdir(RUN, 0700);
	int fd = open(LOCK, O_RDWR | O_CREAT | O_CLOEXEC, 0600);
	for (double end = now() + 20; fd >= 0 && flock(fd, LOCK_EX | LOCK_NB); usleep(100000)) {
		if (!wait || now() > end) {
			close(fd);
			fail("busy");
			return -1;
		}
		close(open(WANTED, O_WRONLY | O_CREAT | O_CLOEXEC, 0600));
	}
	if (fd >= 0)
		unlink(WANTED);
	return fd;
}

/* Detaches a process that no longer holds rpcd's pipes. True in the child. */
static bool background(void)
{
	pid_t pid = fork();
	if (pid)
		return false;
	setsid();
	int fd = open("/dev/null", O_RDWR);
	dup2(fd, 0);
	dup2(fd, 1);
	dup2(fd, 2);
	/* The connection cannot be shared with the parent. */
	bus = ubus_connect(NULL);
	if (!bus || ubus_lookup_id(bus, "udx.cellular", &cellular))
		_exit(1);
	return true;
}

/* Operators want to hear about every change. The network may need a while after a switch,
 * and the page comes first, so this happens later and steps aside for anybody else. What
 * could not be sent stays on the card for the next time. */
static void notify_later(int lock)
{
	static const unsigned pauses[] = {15, 45, 240};
	if (!background())
		return;
	close(lock);
	int only = open(RUN "/notify", O_RDWR | O_CREAT | O_CLOEXEC, 0600);
	if (only < 0 || flock(only, LOCK_EX | LOCK_NB))
		_exit(0);
	yielding = true;
	for (size_t i = 0; i < sizeof(pauses) / sizeof(*pauses); i++) {
		sleep(pauses[i]);
		lock = lock_card(false);
		if (lock < 0)
			continue;
		bool sent = RUN_LPAC(NULL, 90, "notification", "process", "-a", "-r");
		close(lock);
		if (sent)
			break;
	}
	_exit(0);
}

/* Whether the card in use is an eSIM card, unless that cannot be told now. */
static bool other_card(void)
{
	J *channel = operate("sim_channel_open", one("aid", ISD_R));
	if (channel)
		json_object_put(operate("sim_channel_close", NULL));
	json_object_put(channel);
	return !channel && refused;
}

static J *load(int lock)
{
	J *out = json_object_new_object(), *info = NULL, *rows = NULL, *notices = NULL;
	if (!RUN_LPAC(&info, 30, "chip", "info")) {
		char why[sizeof(failure)];
		snprintf(why, sizeof(why), "%s", failure);
		bool other = other_card();
		json_object_object_add(out, "present", json_object_new_boolean(!other));
		if (!other)
			put(out, "error", why);
		return out;
	}
	json_object_object_add(out, "present", json_object_new_boolean(true));
	put(out, "eid", text(info, "eidValue"));
	J *more = json_object_object_get(info, "EUICCInfo2");
	put(out, "firmware", text(more, "euiccFirmwareVer"));
	json_object_object_add(
	    out, "free",
	    json_object_get(json_object_object_get(
		json_object_object_get(more, "extCardResource"), "freeNonVolatileMemory")));
	json_object_put(info);
	if (!RUN_LPAC(&rows, 30, "profile", "list"))
		put(out, "error", failure);
	J *list = json_object_new_array();
	for (size_t i = 0; rows && i < json_object_array_length(rows); i++) {
		J *from = json_object_array_get_idx(rows, i), *row = json_object_new_object();
		put(row, "iccid", text(from, "iccid"));
		put(row, "nickname", text(from, "profileNickname"));
		put(row, "name", text(from, "profileName"));
		put(row, "provider", text(from, "serviceProviderName"));
		const char *state = text(from, "profileState");
		json_object_object_add(row, "enabled",
				       json_object_new_boolean(state && !strcmp(state, "enabled")));
		json_object_array_add(list, row);
	}
	json_object_put(rows);
	json_object_object_add(out, "profiles", list);
	RUN_LPAC(&notices, 30, "notification", "list");
	int waiting = notices ? (int)json_object_array_length(notices) : 0;
	json_object_object_add(out, "notices", json_object_new_int(waiting));
	if (waiting)
		notify_later(lock);
	json_object_put(notices);
	return out;
}

static bool change(const char *method, J *args)
{
	const char *iccid = text(args, "iccid");
	if (!digits(iccid, 18, 20))
		return fail("invalid ICCID");
	if (!strcmp(method, "rename")) {
		const char *name = text(args, "name");
		if (!name || strlen(name) > 64)
			return fail("name too long");
		return RUN_LPAC(NULL, 30, "profile", "nickname", iccid, name);
	}
	if (!strcmp(method, "remove"))
		return RUN_LPAC(NULL, 60, "profile", "delete", iccid);
	/* Without the refresh flag the card changes nothing until it is restarted. */
	if (!RUN_LPAC(NULL, 30, "profile", method, iccid, "0"))
		return false;
	J *restarted = operate("sim_restart", NULL);
	json_object_put(restarted);
	return restarted != NULL;
}

static bool download(J *args)
{
	const char *code = text(args, "code"), *confirm = text(args, "confirm");
	size_t n = code ? strlen(code) : 0;
	if (n < 8 || n > 400 || strncmp(code, "LPA:1$", 6) ||
	    strspn(code, "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789.:$-_") != n)
		return fail("invalid activation code");
	if (confirm && strlen(confirm) > 64)
		return fail("invalid confirmation code");
	int lock = lock_card(false);
	if (lock < 0)
		return false;
	unlink(ANSWER);
	job = json_object_new_object();
	put(job, "state", "running");
	save_job();
	if (!background()) {
		json_object_put(job);
		job = NULL;
		return true;
	}
	bool ok = confirm && *confirm
		      ? RUN_LPAC(NULL, 900, "profile", "download", "-p", "-a", code, "-c", confirm)
		      : RUN_LPAC(NULL, 900, "profile", "download", "-p", "-a", code);
	const char *state = text(job, "state");
	if (ok) {
		json_object_object_add(job, "percent", json_object_new_int(100));
		put(job, "state", "done");
	} else if (!state || strcmp(state, "cancelled")) {
		put(job, "state", "failed");
		put(job, "error", failure);
	}
	save_job();
	if (ok)
		notify_later(lock);
	_exit(0);
}

static bool answer(const char *method)
{
	J *o = json_object_from_file(STATE);
	const char *state = text(o, "state");
	bool asked = state && !strcmp(state, "confirm");
	json_object_put(o);
	if (!asked)
		return fail("nothing to confirm");
	FILE *f = fopen(ANSWER ".new", "w");
	if (!f)
		return fail("system: %s", strerror(errno));
	fputc(!strcmp(method, "accept") ? 'y' : 'n', f);
	fclose(f);
	return !rename(ANSWER ".new", ANSWER);
}

static bool working(J *o)
{
	const char *state = text(o, "state");
	return state && (!strcmp(state, "running") || !strcmp(state, "confirm"));
}

/* A process that died leaves "running" behind, but not its lock. */
static J *progress(void)
{
	J *o = json_object_from_file(STATE);
	int lock = working(o) ? lock_card(false) : -1;
	if (lock >= 0) {
		json_object_put(o);
		o = json_object_from_file(STATE);
		if (working(o)) {
			put(o, "state", "failed");
			put(o, "error", "interrupted");
		}
		close(lock);
	}
	/* Answered, but not picked up yet. */
	if (working(o) && !access(ANSWER, F_OK))
		put(o, "state", "running");
	return o ? o : json_object_new_object();
}

static J *handle(const char *method, J *args)
{
	if (!strcmp(method, "progress"))
		return progress();
	if (!strcmp(method, "network")) {
		J *out = json_object_new_object();
		put(out, "via", lent() ? "computer" : online() ? "own" : NULL);
		return out;
	}
	if (!strcmp(method, "accept") || !strcmp(method, "decline"))
		return answer(method) ? json_object_new_object() : NULL;
	if (!strcmp(method, "download"))
		return download(args) ? json_object_new_object() : NULL;
	/* A download takes minutes; nobody waits for that. */
	J *other = progress();
	int lock = lock_card(!working(other));
	json_object_put(other);
	if (lock < 0)
		return NULL;
	if (!strcmp(method, "load"))
		return load(lock);
	if (!strcmp(method, "notify")) {
		bool ok = RUN_LPAC(NULL, 25, "notification", "process", "-a", "-r");
		return ok ? json_object_new_object() : NULL;
	}
	if (!change(method, args))
		return NULL;
	if (strcmp(method, "rename"))
		notify_later(lock);
	return json_object_new_object();
}

int main(int argc, char **argv)
{
	static const char methods[] =
	    "{\"load\":{},\"network\":{},\"progress\":{},\"accept\":{},\"decline\":{},\"notify\":{},"
	    "\"download\":{\"code\":\"str\",\"confirm\":\"str\"},"
	    "\"enable\":{\"iccid\":\"str\"},\"disable\":{\"iccid\":\"str\"},"
	    "\"remove\":{\"iccid\":\"str\"},\"rename\":{\"iccid\":\"str\",\"name\":\"str\"}}";
	signal(SIGPIPE, SIG_IGN);
	if (argc == 2 && !strcmp(argv[1], "list")) {
		puts(methods);
		return 0;
	}
	if (argc != 3 || strcmp(argv[1], "call"))
		return 1;
	J *known = json_tokener_parse(methods);
	bool valid = json_object_object_get_ex(known, argv[2], NULL);
	json_object_put(known);
	if (!valid)
		return 1;
	char input[4096];
	size_t n = fread(input, 1, sizeof(input) - 1, stdin);
	input[n] = 0;
	J *args = json_tokener_parse(input), *out = NULL;
	bus = ubus_connect(NULL);
	if (!bus || ubus_lookup_id(bus, "udx.cellular", &cellular))
		fail("cellular: not running");
	else
		out = handle(argv[2], args);
	if (!out) {
		out = json_object_new_object();
		put(out, "error", failure);
	}
	puts(json_object_to_json_string_ext(out, JSON_C_TO_STRING_PLAIN));
	return 0;
}
