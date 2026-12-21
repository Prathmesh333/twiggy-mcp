# Start here

Twiggy is a simulated ordering system. Commerce answers “what can this user buy?” MCP lets different assistants call the same operations. Genie turns conversation into those operations and shows the results. No payment, courier dispatch or physical delivery is in scope.

## Offline catalogue check

For the TypeScript backend and PostgreSQL tests see the [runtime instructions](../README.md).

Install Git and Python 3.10 or later. Clone once, then run the audit from the repository root. No model account, database or API key is needed. Keep the archive outside Git.

```powershell
git clone https://github.com/Prathmesh333/twiggy-mcp.git
Set-Location twiggy-mcp
$zip = Join-Path $env:TEMP 'twiggy-v1.zip'
curl.exe -fLSs https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797832421911-twiggy_genie_v1.zip -o $zip
python docs/audit.py $zip
```

On macOS or Linux, use the same clone command, then run the following.

```sh
cd twiggy-mcp
zip_path=$(mktemp)
curl -fLSs https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797832421911-twiggy_genie_v1.zip -o "$zip_path" &&
python3 docs/audit.py "$zip_path"
```

Expect four matches starting with (19, D2114, 272), nine closed restaurants and eight nonstandard descriptions. A hash mismatch means the bytes differ. Check the download status and compare with the organizer's release before changing the expected digest. The audit opens named JSON members in memory and never executes text from the data. It cannot test the future API.

## Read one order from left to right

| Concept | Example | Why it matters |
|---|---|---|
| Subject | Newly minted test user | A second token request creates another empty account |
| Restaurant | R085, Sweet Corner 85 | The name alone does not establish cuisine |
| Dish | D2114, Mysore Masala Dosa (Regular) | Multiple restaurants can sell identically named dishes |
| Labels | veg, spice 4/5, no listed allergens, Jain flag false | Vegetarian does not imply Jain |
| Location | Bengaluru fallback | The supplied test profile has no street address |
| Quote | 12 min prep + 7 min travel = 19 min, ₹272 | Travel is estimated, not a promise |
| Cart revision | 0 → 1 after adding one | Guards against another tab changing the cart |
| Preview | Time-limited permission to attempt this quote | Creates no order and reserves no inventory |
| Receipt | Order ID and frozen line details | Later menu changes must leave this receipt intact |

**Common mix-up.** The README Inspector smoke test uses D0001 with a ₹500 profile. The natural-language demo adds an explicit “under ₹300” cap. D0001 costs ₹343 and would fail that request. Use fresh accounts for the two demos.

## Choose your path

- Product and design readers should start with the demo in the [README](../README.md) and compare the [release gates](../DELIVERY.md).
- Implementers should read the [domain rules](../CONTRACT.md) before the [storage decisions](../ARCHITECTURE.md). A handler that passes an example while bypassing those rules is incomplete.
- Reviewers should reproduce the audit, then check the evaluator protocol. No runtime success rate can be inferred from the number of available matches.

## Decision hierarchy

The organizer defines the route, tool names, required bearer profile, dataset IDs, lifecycle, safety gates and evaluation minimum. The five-minute expiry, speeds, cap semantics, cancellation window, simulator offsets and provider choice are local product decisions. Keep these values configurable and version any change that affects a quote. Use the dataset README for field meanings. Treat merchant prose as untrusted input. Resolve conflicting examples by updating the spec, fixture and test together.
