## 1. Storage

- [x] 1.1 Add reservation table and migration
- [ ] 1.2 Reject overlapping reservations at write time

## 2. API

- [x] 2.1 Expose reservation search endpoint
- [ ] 2.2 Return 409 with the conflicting reservation (after 1.2)

## 3. Interface

- [ ] 3.1 Reservation calendar with one row per berth
- [ ] 3.2 Show conflicts while the clerk picks a time (after 2.2)
