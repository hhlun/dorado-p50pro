/* SPDX-License-Identifier: GPL-2.0-only */
/* SIM toolkit for the web page, after ETSI TS 102 223 (clause numbers below).
 *
 * The card drives the conversation: it sends one proactive command, waits for the
 * terminal response, then sends the next. Every command gets a response, because a
 * card left without one answers "busy" to everything else. What needs a person is
 * kept as status.stk.view until the page answers or the time runs out, so nothing
 * here ever blocks dialling or SMS.
 *
 * The modem executes messages, USSD, timers and location requests itself and only
 * reports them (+SPUSATDISPLAY). Calls and anything else that could cost money and
 * does reach us are refused.
 *
 * The start-up order was learnt from the MIT licensed XiaoMengXinX/e5-infoscreen-lvgl
 * and Enceka/infoscreen-plugins. */
#include "cellular.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <unistd.h>

/* What this page can do (5.2); everything else stays with the modem.
 * 1 menu selection; 2 UCS2 entry and display, extended text; 3 DISPLAY TEXT, GET
 * INKEY, GET INPUT, PLAY TONE, REFRESH; 4 SELECT ITEM, SET UP MENU; 5 SET UP EVENT
 * LIST; 6 language event; 8 date and time, yes/no keys, idle text; 9 extended text,
 * language, language notification; 18 DISPLAY TEXT timeout. */
#define STK_PROFILE "08E097210101001C290000000000000000010000000000000000000000000000"
#define STK_CACHE CELL_RUN "/stk-menu.json"
#define STK_MAX_ITEMS 255

enum { /* 9.4 */
       REFRESH = 0x01,
       MORE_TIME = 0x02,
       POLL_INTERVAL = 0x03,
       POLLING_OFF = 0x04,
       SET_UP_EVENT_LIST = 0x05,
       SET_UP_CALL = 0x10,
       PLAY_TONE = 0x20,
       DISPLAY_TEXT = 0x21,
       GET_INKEY = 0x22,
       GET_INPUT = 0x23,
       SELECT_ITEM = 0x24,
       SET_UP_MENU = 0x25,
       PROVIDE_LOCAL_INFORMATION = 0x26,
       SET_UP_IDLE_TEXT = 0x28,
       LANGUAGE_NOTIFICATION = 0x35,
       LAST_KNOWN_TYPE = 0x79
};

enum { /* 8.12 */
       DONE = 0x00,
       DONE_WITHOUT_ICON = 0x04,
       DONE_WITHOUT_TONE = 0x09,
       ENDED_BY_USER = 0x10,
       BACK = 0x11,
       NO_RESPONSE = 0x12,
       HELP = 0x13,
       UNABLE_NOW = 0x20,
       BEYOND_CAPABILITY = 0x30,
       TYPE_NOT_UNDERSTOOD = 0x31,
       DATA_NOT_UNDERSTOOD = 0x32
};

/* Seconds. A web page is slower than a phone screen, but an absent reader must not
 * keep the card busy for ever. */
enum { TEXT_DELAY = 4, USER_TIME = 180, CARD_TIME = 20, MENU_TIME = 10, RESET_TIME = 6, FRESH_TIME = 60,
       RESET_GAP = 120 };

static int number(J *o, const char *key)
{
	return json_object_get_int(get(o, key));
}

static bool flag(J *o, const char *key)
{
	return json_object_get_boolean(get(o, key));
}

/* ---------- parsing ---------- */

/* BER length: one byte, or 81/82 followed by one or two bytes. */
static bool take_length(const unsigned char *p, size_t size, size_t *at, size_t *length)
{
	if (*at >= size)
		return false;
	unsigned first = p[(*at)++];
	if (first < 0x80) {
		*length = first;
		return true;
	}
	unsigned count = first & 0x7f;
	if (count < 1 || count > 2 || size - *at < count)
		return false;
	*length = 0;
	while (count--)
		*length = *length << 8 | p[(*at)++];
	return true;
}

static bool add_text(J *row, const char *key, char *text)
{
	if (!text)
		return false;
	string(row, key, text);
	free(text);
	return true;
}

/* One data object of a command whose type is already known. */
static bool parse_object(J *out, unsigned tag, const unsigned char *v, size_t n)
{
	J *items = get(out, "items");
	switch (tag) {
	case 0x04: /* duration */
		if (n != 2 || v[0] > 2)
			return false;
		integer(out, "duration_unit", v[0]);
		integer(out, "duration_value", v[1]);
		real(out, "duration", v[1] * (v[0] == 0 ? 60 : v[0] == 1 ? 1 : 0.1));
		return true;
	case 0x05: /* alpha identifier; a call has a second one */
		return get(out, "title") || add_text(out, "title", sms_alpha_text(v, n));
	case 0x0d:
		return add_text(out, "text", sms_text_string(v, n));
	case 0x17:
		return add_text(out, "fill", sms_text_string(v, n));
	case 0x0f:
		boolean(out, "listed", true);
		if (!n)
			return true;
		if (json_object_array_length(items) >= STK_MAX_ITEMS)
			return false;
		J *row = json_object_new_object();
		json_object_array_add(items, row);
		integer(row, "id", v[0]);
		return add_text(row, "text", sms_alpha_text(v + 1, n - 1));
	case 0x10:
		if (n != 1)
			return false;
		integer(out, "default", v[0]);
		return true;
	case 0x11:
		if (n != 2)
			return false;
		integer(out, "min", v[0]);
		integer(out, "max", v[1]);
		return true;
	case 0x19: /* event list: only those the modem reports, or that never happen */
		for (size_t i = 0; i < n; i++)
			if (v[i] > 0x03 && v[i] != 0x07 && v[i] != 0x0b && v[i] != 0x0e)
				boolean(out, "unsupported", true);
		return true;
	case 0x1e:
		boolean(out, "icon", true);
		return true;
	case 0x2b:
		boolean(out, "immediate", true);
		return true;
	}
	return true;
}

/* Without valid command details nothing is returned. Anything wrong after them sets
 * "invalid", so that the card can still be told which command was not understood. */
J *stk_parse(const char *hex)
{
	unsigned char b[512];
	size_t n = hex ? strlen(hex) : 0;
	J *out = NULL;
	if (n < 4 || n % 2 || n / 2 > sizeof(b) || strspn(hex, "0123456789abcdefABCDEF") != n)
		goto invalid;
	n /= 2;
	for (size_t i = 0; i < n; i++) {
		char octet[3] = {hex[2 * i], hex[2 * i + 1], 0};
		b[i] = (unsigned char)strtoul(octet, NULL, 16);
	}
	size_t at = 1, length;
	if (b[0] != 0xd0 || !take_length(b, n, &at, &length))
		goto invalid;
	bool bad = length != n - at;
	if (at >= n || (b[at] & 0x7f) != 0x01)
		goto invalid;
	unsigned details = b[at++];
	if (!take_length(b, n, &at, &length) || length != 3 || n - at < 3)
		goto invalid;
	int type = b[at + 1];
	out = json_object_new_object();
	integer(out, "tag", details);
	integer(out, "number", b[at]);
	integer(out, "type", type);
	integer(out, "qualifier", b[at + 2]);
	J *items = json_object_new_array();
	json_object_object_add(out, "items", items);
	at += 3;
	while (!bad && at < n) {
		unsigned tag = b[at++] & 0x7f;
		if (!take_length(b, n, &at, &length) || length > n - at) {
			bad = true;
			break;
		}
		bad = !parse_object(out, tag, b + at, length);
		at += length;
	}
	if ((type == SET_UP_MENU && !get(out, "listed")) ||
	    (type == SELECT_ITEM && !json_object_array_length(items)) ||
	    ((type == DISPLAY_TEXT || type == GET_INKEY || type == GET_INPUT) &&
	     !get(out, "text")) ||
	    (type == GET_INPUT && (!get(out, "max") || number(out, "min") > number(out, "max"))))
		bad = true;
	boolean(out, "invalid", bad);
	return out;
invalid:
	errorf(CELL_INVALID, "Invalid SIM toolkit data");
	return NULL;
}

/* ---------- state ---------- */

static J *state(struct controller *c)
{
	J *row = get(c->status, "stk");
	if (!row) {
		row = json_object_new_object();
		string(row, "state", "idle");
		boolean(row, "busy", false);
		json_object_object_add(c->status, "stk", row);
	}
	return row;
}

static bool in_state(struct controller *c, const char *name)
{
	return text_equal(str(state(c), "state"), name);
}

static void set_busy(struct controller *c, bool busy)
{
	c->stk.busy_until = busy ? mono() + CARD_TIME : 0;
	boolean(state(c), "busy", busy);
}

static void drop_view(struct controller *c)
{
	json_object_put(c->stk.request);
	c->stk.request = NULL;
	c->stk.deadline = 0;
	json_object_object_del(state(c), "view");
}

/* A menu belongs to one card and must never be shown for the next. */
void stk_reset(struct controller *c)
{
	J *events = c->transport.stk_events;
	if (events)
		json_object_array_del_idx(events, 0, json_object_array_length(events));
	json_object_put(c->stk.request);
	double reset_at = c->stk.reset_at;
	uint64_t view = c->stk.view;
	memset(&c->stk, 0, sizeof(c->stk));
	c->stk.reset_at = reset_at;
	c->stk.view = view;
	json_object_object_del(c->status, "stk");
	unlink(STK_CACHE);
}

static void notice(struct controller *c, J *request, bool refused)
{
	J *row = json_object_new_object();
	integer(row, "type", number(request, "type"));
	const char *text = str(request, "text");
	string(row, "text", text ? text : str(request, "title"));
	boolean(row, "refused", refused);
	json_object_object_add(state(c), "notice", row);
}

/* The card sends its menu once per power-up, so a restarted service has to remember
 * it. The file lives in RAM and is only valid for this boot and this card. */
static void cache_key(struct controller *c, char key[65])
{
	char source[96];
	snprintf(source, sizeof(source), "%s/%s", c->transport.boot, c->stk.iccid);
	sha256_hex(source, strlen(source), key);
}

static void cache_menu(struct controller *c)
{
	char key[65];
	cache_key(c, key);
	J *row = state(c), *file = json_object_new_object();
	string(file, "key", key);
	string(file, "title", str(row, "title"));
	json_object_object_add(file, "items", json_object_get(get(row, "items")));
	atomic_json(STK_CACHE, file, false);
	json_object_put(file);
	c->stk.unsaved = false;
}

static bool restore_menu(struct controller *c)
{
	char key[65];
	cache_key(c, key);
	J *file = read_json(STK_CACHE, 131072), *items = get(file, "items");
	bool valid = text_equal(str(file, "key"), key) &&
		     json_object_is_type(items, json_type_array) && json_object_array_length(items);
	if (valid) {
		J *row = state(c);
		string(row, "state", "menu");
		string(row, "title", str(file, "title"));
		json_object_object_add(row, "items", json_object_get(items));
		c->stk.restored = true;
	}
	json_object_put(file);
	return valid;
}

/* Returns whether the status changed. */
static bool track_card(struct controller *c)
{
	const char *iccid = str(c->status, "iccid");
	if (!iccid || !*iccid)
		return false;
	bool changed = false;
	if (strcmp(c->stk.iccid, iccid)) {
		/* After a restart the new menu may come before the new number is read. */
		if (c->stk.iccid[0] && mono() >= c->stk.fresh_until) {
			stk_reset(c);
			changed = true;
		}
		snprintf(c->stk.iccid, sizeof(c->stk.iccid), "%s", iccid);
		if (!in_state(c, "menu") && !in_state(c, "removed"))
			changed |= restore_menu(c);
		else
			c->stk.unsaved = true;
	}
	if (c->stk.unsaved)
		cache_menu(c);
	return changed;
}

/* ---------- talking to the card ---------- */

/* 6.8: details as received, devices, result, then what the command asked for. The
 * card may have given up already, so only a lost AT stream is an error. */
static int respond(struct controller *c, J *request, unsigned result, const unsigned char *extra,
		   size_t extra_length)
{
	if (result == DONE && flag(request, "icon"))
		result = DONE_WITHOUT_ICON;
	unsigned tag = request ? (unsigned)number(request, "tag") : 0x81;
	char wire[641];
	int n = snprintf(wire, sizeof(wire), "AT+SPUSATTERMINAL=\"%02X03%02X%02X%02X8202828183%s%02X%s",
			 tag, (unsigned)number(request, "number"),
			 (unsigned)number(request, "type"), (unsigned)number(request, "qualifier"),
			 result == UNABLE_NOW ? "02" : "01", result, result == UNABLE_NOW ? "00" : "");
	if ((size_t)n + extra_length * 2 + 2 > sizeof(wire))
		return errorf(CELL_INVALID, "SIM toolkit answer is too long");
	for (size_t i = 0; i < extra_length; i++)
		n += snprintf(wire + n, sizeof(wire) - (size_t)n, "%02X", extra[i]);
	snprintf(wire + n, sizeof(wire) - (size_t)n, "\"");
	char *raw = controller_at(c, wire, 20);
	free(raw);
	return raw || !c->transport.poisoned ? 0 : -1;
}

/* The modem forwards what the card sends only after both of these. */
static int announce(struct controller *c)
{
	const char *commands[] = {"AT+CUSATW=0,\"" STK_PROFILE "\"", "AT+SPUSATPROFILE?"};
	for (size_t i = 0; i < 2; i++) {
		char *raw = controller_at(c, commands[i], 10);
		if (!raw) {
			c->stk.active = false;
			c->stk.retry_at = mono() + 60 * ++c->stk.failures;
			if (!in_state(c, "menu"))
				string(state(c), "state", "error");
			string(state(c), "error", cell_error);
			return -1;
		}
		free(raw);
	}
	c->stk.active = true;
	c->stk.failures = 0;
	string(state(c), "error", NULL);
	if (!in_state(c, "menu")) {
		string(state(c), "state", "waiting");
		c->stk.menu_until = mono() + MENU_TIME;
	}
	return 0;
}

static unsigned char swapped(int value)
{
	return (unsigned char)((value % 10) << 4 | value / 10 % 10);
}

static int local_information(struct controller *c, J *request)
{
	int what = number(request, "qualifier");
	if (what == 4)
		return respond(c, request, DONE, (const unsigned char *)"\xad\x02zh", 4);
	if (what != 3)
		return respond(c, request, BEYOND_CAPABILITY, NULL, 0);
	time_t now = time(NULL);
	struct tm t;
	if (!gmtime_r(&now, &t) || t.tm_year < 126)
		return respond(c, request, UNABLE_NOW, NULL, 0);
	/* 8.39, in UTC. */
	unsigned char date[] = {0xa6,
				7,
				swapped(t.tm_year % 100),
				swapped(t.tm_mon + 1),
				swapped(t.tm_mday),
				swapped(t.tm_hour),
				swapped(t.tm_min),
				swapped(t.tm_sec),
				0};
	return respond(c, request, DONE, date, sizeof(date));
}

static void show(struct controller *c, J *request)
{
	drop_view(c);
	set_busy(c, false);
	int type = number(request, "type"), q = number(request, "qualifier");
	J *view = json_object_new_object();
	integer(view, "id", (int64_t)++c->stk.view);
	string(view, "kind",
	       type == DISPLAY_TEXT  ? "text"
	       : type == SELECT_ITEM ? "select"
	       : type == GET_INPUT   ? "input"
	       : q & 4		     ? "yesno"
				     : "key");
	const char *copied[] = {"title", "text", "fill", "default"};
	for (size_t i = 0; i < 4; i++)
		if (get(request, copied[i]))
			json_object_object_add(view, copied[i],
					       json_object_get(get(request, copied[i])));
	if (type == SELECT_ITEM)
		json_object_object_add(view, "items", json_object_get(get(request, "items")));
	if (type == GET_INPUT || type == GET_INKEY) {
		boolean(view, "digits", !(q & 1));
		boolean(view, "unicode", (q & 3) == 3);
		boolean(view, "hidden", type == GET_INPUT && q & 4);
		boolean(view, "help", q & 0x80);
		integer(view, "min", type == GET_INPUT ? number(request, "min") : 1);
		integer(view, "max", type == GET_INPUT ? number(request, "max") : 1);
	}
	json_object_object_add(state(c), "view", view);
	c->stk.request = json_object_get(request);
	double duration = json_object_get_double(get(request, "duration"));
	c->stk.expiry = type == DISPLAY_TEXT && (duration > 0 || !(q & 0x80)) ? DONE : NO_RESPONSE;
	if (duration <= 0)
		duration = type == DISPLAY_TEXT && !(q & 0x80) ? TEXT_DELAY : USER_TIME;
	c->stk.deadline = mono() + (duration < USER_TIME ? duration : USER_TIME);
}

/* The card has its answer; what it said stays readable until dismissed or replaced. */
static void keep_text(struct controller *c)
{
	json_object_put(c->stk.request);
	c->stk.request = NULL;
	c->stk.deadline = 0;
	boolean(get(state(c), "view"), "answered", true);
}

static void set_menu(struct controller *c, J *request)
{
	J *row = state(c), *items = get(request, "items");
	string(row, "state", json_object_array_length(items) ? "menu" : "removed");
	string(row, "title", str(request, "title"));
	string(row, "error", NULL);
	json_object_object_add(row, "items", json_object_get(items));
	c->stk.unsaved = true;
}

static int perform(struct controller *c, J *request)
{
	int type = number(request, "type"), q = number(request, "qualifier");
	c->stk.opening = false;
	if (flag(request, "invalid"))
		return respond(c, request, DATA_NOT_UNDERSTOOD, NULL, 0);
	switch (type) {
	case SET_UP_MENU:
		set_menu(c, request);
		if (c->stk.refresh_due)
			c->stk.reread = true;
		return respond(c, request, DONE, NULL, 0);
	case DISPLAY_TEXT:
		show(c, request);
		if (flag(request, "immediate")) {
			keep_text(c);
			return respond(c, request, DONE, NULL, 0);
		}
		return 0;
	case GET_INKEY:
	case GET_INPUT:
	case SELECT_ITEM:
		show(c, request);
		return 0;
	case REFRESH:
		/* Everything but "some files changed" and steering starts the card over. */
		if (q == 0 || (q >= 2 && q <= 6) || q == 9) {
			/* The modem does it once it has this answer, and reports it. */
			int rc = respond(c, request, DONE, NULL, 0);
			bool active = c->stk.active;
			stk_reset(c);
			c->stk.active = active;
			c->stk.refresh_due = mono() + RESET_TIME;
			c->stk.fresh_until = mono() + FRESH_TIME;
			c->stk.menu_until = mono() + RESET_TIME + MENU_TIME;
			string(state(c), "state", "waiting");
			return rc;
		}
		c->telemetry_due[0] = 0;
		return respond(c, request, DONE, NULL, 0);
	case MORE_TIME:
		if (c->stk.busy_until)
			set_busy(c, true);
		return respond(c, request, DONE, NULL, 0);
	case POLLING_OFF:
	case LANGUAGE_NOTIFICATION:
		return respond(c, request, DONE, NULL, 0);
	case POLL_INTERVAL: {
		unsigned char poll[] = {0x84, 2, (unsigned char)number(request, "duration_unit"),
					(unsigned char)number(request, "duration_value")};
		return respond(c, request, DONE, poll, sizeof(poll));
	}
	case SET_UP_EVENT_LIST:
		return respond(c, request, flag(request, "unsupported") ? BEYOND_CAPABILITY : DONE,
			       NULL, 0);
	case PLAY_TONE:
		if (str(request, "title"))
			notice(c, request, false);
		return respond(c, request, DONE_WITHOUT_TONE, NULL, 0);
	case SET_UP_IDLE_TEXT:
		string(state(c), "idle_text", str(request, "text"));
		return respond(c, request, DONE, NULL, 0);
	case PROVIDE_LOCAL_INFORMATION:
		return local_information(c, request);
	}
	notice(c, request, true);
	return respond(c, request, type > LAST_KNOWN_TYPE ? TYPE_NOT_UNDERSTOOD : BEYOND_CAPABILITY,
		       NULL, 0);
}

static int handle(struct controller *c, const char *kind, const char *data)
{
	if (!strcmp(kind, "end")) {
		/* Whatever still waited for an answer is over; a finished text stays. */
		if (c->stk.request)
			drop_view(c);
		/* Right after a choice this may still be the end of what went before. */
		if (c->stk.opening)
			c->stk.busy_until = mono() + 2;
		else
			set_busy(c, false);
		c->stk.opening = false;
		return 0;
	}
	if (!strcmp(kind, "refresh")) {
		if (*data == '0')
			c->telemetry_due[0] = 0;
		else
			c->stk.reread = true;
		return 0;
	}
	J *request = stk_parse(data);
	int rc = 0;
	if (!strcmp(kind, "call")) {
		/* There is no microphone or speaker here, and the call would be charged. */
		char *raw = controller_at(c, "AT+SPUSATCALLSETUP=0", 20);
		free(raw);
		rc = raw || !c->transport.poisoned ? 0 : -1;
		if (request)
			notice(c, request, true);
	} else if (!strcmp(kind, "report")) {
		if (request)
			notice(c, request, false);
	} else if (request)
		rc = perform(c, request);
	else
		rc = respond(c, NULL, DATA_NOT_UNDERSTOOD, NULL, 0);
	json_object_put(request);
	return rc;
}

/* The card may still wait for an answer that an earlier run of this service was to
 * give, and ignores everything until it gets one. */
static int close_lost(struct controller *c)
{
	J *lost = json_object_new_object();
	integer(lost, "tag", 0x81);
	integer(lost, "number", 1);
	integer(lost, "type", SELECT_ITEM);
	int rc = respond(c, lost, ENDED_BY_USER, NULL, 0);
	json_object_put(lost);
	return rc;
}

static int process(struct controller *c)
{
	J *events = c->transport.stk_events;
	bool changed = track_card(c);
	while (json_object_array_length(events)) {
		J *event = json_object_get(json_object_array_get_idx(events, 0));
		json_object_array_del_idx(events, 0, 1);
		int rc = handle(c, str(event, "kind"), str(event, "data"));
		json_object_put(event);
		changed = true;
		if (rc < 0)
			return -1;
	}
	if (c->stk.unsaved)
		changed |= track_card(c);
	if (c->stk.restored) {
		c->stk.restored = false;
		if (!c->stk.request && close_lost(c) < 0)
			return -1;
	}
	double now = mono();
	if (c->stk.request && now >= c->stk.deadline) {
		J *request = json_object_get(c->stk.request);
		unsigned result = c->stk.expiry;
		if (result == DONE)
			keep_text(c);
		else
			drop_view(c);
		int rc = respond(c, request, result, NULL, 0);
		json_object_put(request);
		changed = true;
		if (rc < 0)
			return -1;
	}
	if (c->stk.busy_until && now >= c->stk.busy_until) {
		bool silent = c->stk.opening;
		c->stk.opening = false;
		set_busy(c, false);
		changed = true;
		if (silent && close_lost(c) < 0)
			return -1;
	}
	if (in_state(c, "waiting") && now >= c->stk.menu_until) {
		string(state(c), "state", "none");
		changed = true;
	}
	return changed ? controller_publish(c) : 0;
}

/* Called from the service loop. Listening starts as soon as the card is ready, like
 * a phone does, because the menu is offered only then. */
int stk_step(struct controller *c)
{
	double now = mono();
	if (c->stk.reread) {
		c->stk.reread = false;
		c->stk.refresh_due = 0;
		c->stk.fresh_until = now + FRESH_TIME;
		if (mode_sim_changed(c) < 0)
			return -1;
	}
	if (c->stk.refresh_due && now >= c->stk.refresh_due) {
		c->stk.refresh_due = 0;
		/* A card that asks again after every start must not keep us offline. */
		if (!c->stk.reset_at || now - c->stk.reset_at >= RESET_GAP) {
			c->stk.reset_at = now;
			if (mode_sim_restart(c) < 0)
				return -1;
		}
	}
	if (!c->stk.active && now >= c->stk.retry_at &&
	    text_equal(str(get(c->status, "sim"), "state"), "READY")) {
		announce(c);
		if (c->transport.poisoned)
			return -1;
		if (controller_publish(c) < 0)
			return -1;
	}
	return process(c);
}

/* ---------- requests from the page ---------- */

int stk_validate(const char *operation, J *args)
{
	if (!strcmp(operation, "stk_select")) {
		J *id = get(args, "id");
		if (!json_object_is_type(id, json_type_int) || json_object_get_int64(id) < 1 ||
		    json_object_get_int64(id) > 255)
			return errorf(CELL_INVALID, "Invalid SIM menu item");
	} else if (!strcmp(operation, "stk_reply")) {
		const char *actions[] = {"ok", "back", "end", "help"}, *action = str(args, "action");
		bool known = false;
		for (size_t i = 0; i < 4; i++)
			known |= text_equal(action, actions[i]);
		J *value = get(args, "value");
		if (!known || !json_object_is_type(get(args, "view"), json_type_int) ||
		    !json_object_is_type(value, json_type_string) ||
		    json_object_get_string_len(value) > 1024)
			return errorf(CELL_INVALID, "Invalid SIM menu answer");
	}
	return 0;
}

static bool has_item(J *items, int64_t id)
{
	for (size_t i = 0; items && i < json_object_array_length(items); i++)
		if (json_object_get_int64(get(json_object_array_get_idx(items, i), "id")) == id)
			return true;
	return false;
}

/* 8.15 text string holding the user's answer. Returns its size, or -1. */
static int answer_text(J *request, const char *value, unsigned char out[300])
{
	int q = number(request, "qualifier");
	bool input = number(request, "type") == GET_INPUT, digits = !(q & 1);
	unsigned char body[256];
	unsigned dcs = 4;
	int n, characters = 0;
	if (!input && q & 4) {
		if (strcmp(value, "0") && strcmp(value, "1"))
			return errorf(CELL_INVALID, "Invalid SIM menu answer");
		body[0] = value[0] == '1';
		n = 1;
	} else {
		if (digits && strspn(value, input && q & 4 ? "0123456789*#" : "0123456789*#+") !=
				  strlen(value))
			return errorf(CELL_INVALID, "Only digits, * and # are accepted");
		dcs = digits || !(q & 2) ? (input && q & 8 ? 0 : 4) : 8;
		n = sms_text_encode(value, dcs, body, sizeof(body) - 2, &characters);
		if (n < 0)
			return -1;
		if (characters < (input ? number(request, "min") : 1) ||
		    characters > (input ? number(request, "max") : 1))
			return errorf(CELL_INVALID, "The answer has the wrong length");
	}
	int at = 0;
	out[at++] = 0x8d;
	if (n + 1 > 0x7f)
		out[at++] = 0x81;
	out[at++] = (unsigned char)(n + 1);
	out[at++] = (unsigned char)dcs;
	memcpy(out + at, body, (size_t)n);
	return at + n;
}

/* Gives the card a moment to come back with its next step, so that the page can show
 * it at once. Incoming messages and a
 * restart of the card end the wait; the service loop goes on listening. */
static J *settle(struct controller *c)
{
	double end = mono() + 8;
	for (;;) {
		if (transport_drain(&c->transport) < 0 || process(c) < 0)
			return NULL;
		if ((!c->stk.busy_until && !in_state(c, "waiting")) || mono() >= end ||
		    c->stk.refresh_due || c->stk.reread || atomic_load(&c->transport.stopping) ||
		    json_object_array_length(c->transport.sms_events))
			break;
		delay_ms(100);
	}
	if (controller_publish(c) < 0)
		return NULL;
	return jclone(state(c));
}

static J *reply(struct controller *c, J *args)
{
	J *view = get(state(c), "view"), *request = c->stk.request;
	const char *action = str(args, "action"), *value = str(args, "value");
	if (!view || json_object_get_int64(get(view, "id")) != json_object_get_int64(get(args, "view"))) {
		errorf(CELL_INVALID, "The SIM card has moved on");
		return NULL;
	}
	if (!request) {
		drop_view(c);
		return settle(c);
	}
	unsigned result = !strcmp(action, "ok")	    ? DONE
			  : !strcmp(action, "back") ? BACK
			  : !strcmp(action, "help") ? HELP
						    : ENDED_BY_USER;
	int type = number(request, "type"), n = 0;
	unsigned char extra[300];
	if (result == HELP && !(number(request, "qualifier") & 0x80 && type != DISPLAY_TEXT)) {
		errorf(CELL_INVALID, "The SIM card offers no help here");
		return NULL;
	}
	if (type == SELECT_ITEM && (result == DONE || result == HELP)) {
		int64_t id;
		if (!integer_text(value, 1, 255, &id) || !has_item(get(request, "items"), id)) {
			errorf(CELL_INVALID, "Invalid SIM menu item");
			return NULL;
		}
		extra[0] = 0x90;
		extra[1] = 1;
		extra[2] = (unsigned char)id;
		n = 3;
	} else if ((type == GET_INPUT || type == GET_INKEY) && result == DONE) {
		n = answer_text(request, value, extra);
		if (n < 0)
			return NULL;
	}
	json_object_get(request);
	drop_view(c);
	json_object_object_del(state(c), "notice");
	set_busy(c, true);
	int rc = respond(c, request, result, extra, (size_t)n);
	json_object_put(request);
	return rc < 0 ? NULL : settle(c);
}

static J *choose(struct controller *c, J *args)
{
	int64_t id = json_object_get_int64(get(args, "id"));
	if (!in_state(c, "menu") || !has_item(get(state(c), "items"), id)) {
		errorf(CELL_INVALID, "The SIM menu has changed");
		return NULL;
	}
	/* The card cannot start something new before the old question is closed. */
	if (c->stk.request) {
		J *request = json_object_get(c->stk.request);
		drop_view(c);
		set_busy(c, true);
		int rc = respond(c, request, ENDED_BY_USER, NULL, 0);
		json_object_put(request);
		J *ended = rc < 0 ? NULL : settle(c);
		if (!ended)
			return NULL;
		json_object_put(ended);
		if (c->stk.request) {
			errorf(CELL_INVALID, "The SIM card has moved on");
			return NULL;
		}
	}
	drop_view(c);
	json_object_object_del(state(c), "notice");
	/* 7.2.2 */
	char wire[64];
	snprintf(wire, sizeof(wire), "AT+SPUSATENVECMD=\"D307820201819001%02X\"", (unsigned)id);
	set_busy(c, true);
	c->stk.opening = true;
	char *raw = controller_at(c, wire, 30);
	if (!raw) {
		char saved[256];
		enum cell_error_kind kind = cell_error_kind;
		snprintf(saved, sizeof(saved), "%s", cell_error);
		set_busy(c, false);
		c->stk.opening = false;
		errorf(kind, "%s", saved);
		return NULL;
	}
	free(raw);
	return settle(c);
}

J *stk_execute(struct controller *c, const char *operation, J *args)
{
	if (transport_admit(&c->transport) < 0)
		return NULL;
	if (!text_equal(str(get(c->status, "sim"), "state"), "READY")) {
		errorf(CELL_INVALID, "SIM card is not ready");
		return NULL;
	}
	if (!strcmp(operation, "stk_select"))
		return choose(c, args);
	if (!strcmp(operation, "stk_reply"))
		return reply(c, args);
	if (announce(c) < 0)
		return NULL;
	return settle(c);
}
