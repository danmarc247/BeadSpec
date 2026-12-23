## Why

Clerks reserve berths by phone and record them in a spreadsheet. Double bookings happen about twice a week in summer.

## What changes

- Reservations are stored per berth and time range
- Overlapping reservations are rejected by the server
- Skippers get an email when their berth changes

## Impact

| Area | Change |
|---|---|
| `api/reservations` | New endpoints |
| `web/calendar` | New view |
