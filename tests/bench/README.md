# Benchmarks

`npm run bench` builds the app and times cold start, pan, drag, edit, style slider,
import, save, and export. It takes about a minute and a half. Each benchmark also
checks that its action really happened.

Results depend on the machine, so compare two runs on the same one:

```bash
git switch main && npm run bench && cp bench-results/latest.json /tmp/main.json
git switch my-branch && BENCH_BASELINE=/tmp/main.json npm run bench
```

The second run fails if a median got more than 25% (and 4 ms) slower. The numbers that
count for a release come from the reference Mac and a real iPad.
