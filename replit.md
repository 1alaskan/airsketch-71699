# Running AirSketch on Replit

## Start the app

The Replit workflow runs the Vite development server on port 5000:

```sh
bun run dev -- --host 0.0.0.0 --port 5000
```

Dependencies are declared in `package.json` and locked in `bun.lock`. Install
them with `bun install --frozen-lockfile`.

## AI commands

The diagram editor runs without external credentials. AI-powered diagram
commands require the `LOVABLE_API_KEY` Replit Secret, which is used server-side
to call the Lovable AI Gateway. Without it, AI commands report that AI is not
configured.
