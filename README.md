# The Wishing Willow

Hang twelve wishes for 2027 on a glowing willow, one on every branch. Come back when the year is over and see which ones came true.

Inspired by the lovely idea behind wishuponagrape.com. Everything here is written and drawn separately.

## What is here

- `index.html`: the willow, the letter, the vision board and the wish wall
- `planner.html`: a detailed money planner that saves on your own device
- `money-planner-2027.xlsx`, `study-planner-2027.xlsx`, `glow-planner-2027.xlsx`: planners for Excel, with a song link for every month
- `music/`: background music by Healing Meditation Music, in five parts
- `_worker.js`: the wish wall and the counters (Cloudflare Pages, D1 database bound as `DB`)
- `_routes.json`: keeps the worker for `/api/` only, so the pages stay free to serve

## Privacy

Wishes and letters stay on the visitor's own device. Only a line someone chooses to post on the wall is stored.
