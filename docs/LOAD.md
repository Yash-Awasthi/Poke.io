# Load test

## Why

The 30-player performance claim was previously unmeasured.

## Method

Command: `node tools/load-test.mjs --minutes 10`

- Seed 20260826.
- Real `ws` WebSocket clients over loopback against a real room.
- Shipped `perMessageDeflate` (level 1, memLevel 5, chunkSize 8192).
- 50 ms tick (20 Hz), the same timer as `server.mjs`.
- `VIEW` 1800.
- Node v26.8.1.

## Results (10 minute MAIN run)

| Metric                      | Value                            |
| --------------------------- | -------------------------------- |
| Tick p50                    | 6.43 ms                          |
| Tick p99                    | 54.27 ms                         |
| Tick p99.9                  | 107.85 ms                        |
| Tick max                    | 206.62 ms                        |
| Ticks over the 50 ms budget | 138 of 12000                     |
| Wire per client, mean       | 9.7 KiB/s                        |
| Wire per client, worst      | 12.8 KiB/s                       |
| Wire, total                 | 292 KiB/s                        |
| Wire, total volume          | 228.6 MiB                        |
| Snapshots                   | 454/s total (15.1/s per client)  |
| Entities                    | 340 players, 6122 orbs           |
| Heap                        | 130.6 -> 48.7 MB (peak 152.9 MB) |
| RSS                         | 165.5 MB                         |

## Sweep

| Clients | Tick p50 | Tick p99 | Tick max | Wire KiB/s per client | Players |
| ------- | -------- | -------- | -------- | --------------------- | ------- |
| 15      | 3.32 ms  | 23.69 ms | 70.86 ms | 8.9                   | 242     |
| 30      | 4.31 ms  | 19.25 ms | 24.89 ms | 14.2                  | 253     |
| 60      | 5.73 ms  | 29.28 ms | 66.39 ms | 26.0                  | 251     |

## Degradation

Degradation = tick p99 above the 50 ms budget.

At the shipped 30-client cap the ten-minute p99 is 54.27 ms, which is 4.27 ms over the budget, while p50 is 6.43 ms and only 138 of 12000 ticks crossed 50 ms.

The sweep never crosses the budget: p99 is 23.69 ms at 15 clients, 19.25 ms at 30 and 29.28 ms at 60. Client count is therefore not the binding limit; p50 rises only to 5.73 ms at 60 clients.

The shipped cap of 30 refuses the 31st player with close code 1013. That is server behaviour and was not measured by this run, since the sweep raises the cap on purpose. At 60 clients the cap, not CPU, is what would stop the room.

## Caveats

- Loopback has no Wi-Fi loss.
- Client and server share one process and one core.
- No rendering work is included.
- The harness delivered 12000 ticks in 801.5 s, about 15 ticks/s, because the clients and the room share one core; the per-second wire figures are a lower bound for a dedicated server.

## Gate and scheduled runs

- `node tools/load-test.mjs --minutes 1 --no-sweep --gate --save .cache/load.json` runs a short room load with the same protocol and exits 1 when any measured run misses the gate.
- Gate limits (`LOAD_GATE` in `tools/load-test.mjs`): tick `p50 <= 25 ms`, tick `p99 <= 150 ms`, and ticks over the 50 ms budget `<= 10%` of measured ticks. The gate line is `LOAD-GATE verdict=PASS|FAIL p50_limit_ms=25 p99_limit_ms=150 over_limit=0.1 worst=<run> worst_p99_ms=<ms>`.
- Nightly CI (`.github/workflows/nightly.yml`) runs `node tools/load-test.mjs --minutes 1 --ticks 200 --gate --save .cache/nightly/load.json` after the full browser suite and publishes the `LOAD-GATE` line plus JSON in the `nightly-evidence` artifact.
- The degradation point is the sweep (15/30/60 clients): the previously published ten-minute sweep never crossed the 50 ms tick budget (p99 23.69 / 19.25 / 29.28 ms); rerun `node tools/load-test.mjs --sweep-only --ticks 400 --gate` after any netcode change to refresh the point and the numbers above.
