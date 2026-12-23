## Context

The arrivals board refreshes every 30 seconds. The weather provider allows one request per minute.

## Goals / Non-Goals

**Goals:** a warning within two minutes of a change in wind speed.

**Non-Goals:** a forecast.

## Decisions

### Cache the wind speed for one minute

All boards share one value, so the number of screens does not matter.

## Risks / Trade-offs

- The provider can be offline. The board then shows the time of the last measurement.
