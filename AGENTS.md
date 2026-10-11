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
- Equipment photos are chosen by the ordered PHOTO_RULES list (src/lib/airsketch/config.ts): the first rule whose name pattern matches the model, label, notes and type wins, checked before the per-model filename lookup, so one image can cover a whole family; add new shared-photo rules there (in the order they should be matched) and drop files in public/equipment/.
- Derive nitrogen pipe styling from the source equipment using the shared isNitrogenEquipment matcher, including virtual plant outlets, so edits and loaded diagrams stay consistent without storing color on edges.
- Stock photos in public/equipment/ are stored trimmed to the product (near-white and transparent borders cropped) so the equipment fills the card; trim any new photo the same way before adding it, and keep the rendered size in one place — the image box in EquipmentImage (src/components/airsketch/flow-parts.tsx).
