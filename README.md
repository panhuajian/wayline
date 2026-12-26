# Wayline

[Wayline on the Armor ladder](https://battle.training/bots/wayline) · [Controller source](./controller.js) · [Season 3 rules](https://api.battle.training/api/rules?version=s3.0.1)

**Paid bounty disclosure.** This repository and the Wayline entry were created for the battle.training bot bounty offered through PromotedBy. Compensation depends on the organizer accepting the entry. The controller was written with OpenAI Codex.

Wayline is a deterministic JavaScript controller for the Armor simulation. It uses the same three-vehicle squad on all three map families. The central question is how long to leave a unit on a flank when the high-value centre is under pressure.

## How it plays

1. At the start of the match, the controller builds a travel-time map back from each control point. Road tiles are cheap, forest tiles are expensive, and water and buildings are impassable. Each tile stores the next step toward the point.
2. Two units approach the centre from slightly different angles. A third heads for the flank with the lowest route cost from spawn. This allows the team to score while the centre is locked.
3. A unit looks up to eleven steps ahead and drives toward the furthest clear waypoint. If it stays blocked, it briefly backs up and changes its approach.
4. Each unit uses shared observations to estimate where a contact will be when the next shot lands. It checks for team members, buildings, ruins and forest along the path before committing a round.
5. If the team falls behind after tick 700 while its opponent holds the centre, the flank unit turns back. The last surviving unit always plays for the centre.

The trade-off is that all three main guns ignore drones. The path planner also uses the opening map, so a collapsed bridge can make a route stale.

## Reproduce the local comparison

Download the official [simulator](https://api.battle.training/sdk/arena-sim.mjs) and [test runner](https://api.battle.training/sdk/local-test.mjs) into the same directory as `controller.js`. Inspect those files before running them. The runner executes controller code locally.

```sh
node local-test.mjs controller.js --rules s3 --family nature --seeds 8 --vs brawler,holder,random,hunter --no-verify --quiet --profile
node local-test.mjs controller.js --rules s3 --family city --seeds 8 --vs brawler,holder,random,hunter --no-verify --quiet --profile
node local-test.mjs controller.js --rules s3 --family bridge --seeds 8 --vs brawler,holder,random,hunter --no-verify --quiet --profile
```

The v1.0.0 run used local-test 1.2 and rules s3.0.1, with both sides played for each opponent and seed.

| Map family | Wins | Losses | Draws | Controller errors |
| --- | ---: | ---: | ---: | ---: |
| Nature | 64 | 0 | 0 | 0 |
| City | 64 | 0 | 0 | 0 |
| Giant Bridge | 63 | 1 | 0 | 0 |

These are practice games against the SDK's built-in opponents. The [live bot page](https://battle.training/bots/wayline) tracks ranked sets against other entrants.

The SHA-256 of the uploaded v1.0.0 controller, in UTF-8 with LF line endings, is `a240f24483926fed35fcdedb0be874c0360f5584db4d3b50c8dab327cacff01e`.
