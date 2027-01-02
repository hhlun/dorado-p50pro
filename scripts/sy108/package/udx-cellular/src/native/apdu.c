/* SPDX-License-Identifier: GPL-2.0-only */
/* A channel to the management application of an eSIM card (GSMA SGP.22 ISD-R), for
 * local programs only: these operations are deliberately missing from the rpcd ACL.
 * Other applications on the card, such as the USIM, cannot be reached. */
#include "cellular.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

/* Everything the GSMA registered for remote SIM provisioning starts like this. */
#define APDU_AID "A000000559"
/* A request is often followed by hundreds more. */
#define APDU_FAST 2

static bool hex(const char *value, size_t minimum, size_t maximum)
{
	size_t n = value ? strlen(value) : 0;
	return n >= minimum && n <= maximum && n % 2 == 0 &&
	       strspn(value, "0123456789ABCDEF") == n;
}

int apdu_validate(const char *operation, J *args)
{
	if (!strcmp(operation, "sim_channel_open")) {
		const char *aid = str(args, "aid");
		if (!hex(aid, 10, 32) || strncmp(aid, APDU_AID, strlen(APDU_AID)))
			return errorf(CELL_INVALID, "This SIM application is not accessible");
	} else if (!strcmp(operation, "sim_apdu") && !hex(str(args, "apdu"), 8, 522))
		return errorf(CELL_INVALID, "Invalid SIM request");
	return 0;
}

static int close_channel(struct controller *c)
{
	if (!c->sim_channel)
		return 0;
	char wire[32];
	snprintf(wire, sizeof(wire), "AT+CCHC=%u", c->sim_channel);
	c->sim_channel = 0;
	char *raw = controller_at(c, wire, 15);
	free(raw);
	return raw || !c->transport.poisoned ? 0 : -1;
}

static J *number_result(const char *key, int64_t value)
{
	J *out = json_object_new_object();
	integer(out, key, value);
	return out;
}

static J *open_channel(struct controller *c, const char *aid)
{
	/* Only one user at a time; whoever left a channel behind is gone. */
	if (close_channel(c) < 0)
		return NULL;
	char wire[64];
	snprintf(wire, sizeof(wire), "AT+CCHO=\"%s\"", aid);
	J *row = controller_query(c, wire, 15, "+CCHO:");
	if (!row)
		return NULL;
	int64_t channel = 0;
	bool valid = integer_text(json_object_get_string(json_object_array_get_idx(row, 0)), 1, 19,
				  &channel);
	json_object_put(row);
	if (!valid) {
		errorf(CELL_MODEM, "The SIM card opened no channel");
		return NULL;
	}
	c->sim_channel = (unsigned)channel;
	return number_result("channel", channel);
}

static J *exchange(struct controller *c, const char *apdu)
{
	if (!c->sim_channel) {
		errorf(CELL_INVALID, "No SIM channel is open");
		return NULL;
	}
	char wire[600];
	snprintf(wire, sizeof(wire), "AT+CGLA=%u,%zu,\"%s\"", c->sim_channel, strlen(apdu), apdu);
	/* Creating keys or a profile on the card takes a while. */
	J *row = controller_query(c, wire, 60, "+CGLA:");
	if (!row)
		return NULL;
	const char *data = json_object_get_string(json_object_array_get_idx(row, 1));
	J *out = NULL;
	if (hex(data, 4, 1024)) {
		out = json_object_new_object();
		string(out, "data", data);
	} else
		errorf(CELL_MODEM, "Invalid SIM answer");
	json_object_put(row);
	return out;
}

J *apdu_execute(struct controller *c, const char *operation, J *args)
{
	if (transport_admit(&c->transport) < 0)
		return NULL;
	if (!strcmp(operation, "sim_restart")) {
		if (close_channel(c) < 0 || mode_sim_restart(c) < 0)
			return NULL;
		return json_object_new_object();
	}
	c->fast_until = mono() + APDU_FAST;
	if (!strcmp(operation, "sim_channel_open"))
		return open_channel(c, str(args, "aid"));
	if (!strcmp(operation, "sim_channel_close"))
		return close_channel(c) < 0 ? NULL : json_object_new_object();
	J *out = exchange(c, str(args, "apdu"));
	c->fast_until = mono() + APDU_FAST;
	return out;
}
