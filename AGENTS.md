<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

- AirSketch AI runs in a TanStack server function (src/lib/airsketch/interpret.functions.ts) calling Claude via Lovable AI Gateway /v1/messages; keeps the key server-side and needs no Supabase.
- Equipment models live in src/lib/airsketch/config.ts (KNOWN_MODELS); edit there so prompt and UI stay in sync.
