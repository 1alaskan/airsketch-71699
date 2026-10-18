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
- Equipment photos are chosen by the ordered PHOTO_RULES list (src/lib/airsketch/config.ts): the first matching rule wins before the per-model filename lookup; rules can check description, model or type. Receiver types and explicit tank models take priority over mounting descriptions so notes about a tank-mounted compressor cannot change a tank's photo; add shared-photo rules there and drop files in public/equipment/.
- Derive nitrogen pipe styling from the source equipment using the shared isNitrogenEquipment matcher, including virtual plant outlets, so edits and loaded diagrams stay consistent without storing color on edges.
- Stock photos in public/equipment/ are stored trimmed to the product (near-white and transparent borders cropped) so the equipment fills the card; trim any new photo the same way before adding it, and keep the rendered size in one place — the image box in EquipmentImage (src/components/airsketch/flow-parts.tsx).
- Persist orthogonal routing on replacement edges and choose the inserted node's incoming/outgoing sides toward the neighboring equipment, preserving outer handles; this prevents diagonal split runs and reversed-direction U-turns. Keep split-side selection and legacy junction repair in the shared pipe-routing module.
- Straighten uses shared obstacle-aware pipe-routing geometry and live measured equipment bounds: prefer common horizontal/vertical runs, otherwise square detours with clearance; never move equipment, cross other cards, or draw diagonal lines.
- Equipment pickers (the Add pipe dialog) list each item as its card number followed by the readable type from TYPE_LABELS (src/lib/airsketch/config.ts); add new node types to that map so pickers never show a raw type key.
- Re-measure equipment connection dots (updateNodeInternals) after the card pop-in animation ends; dots measured mid-animation leave pipe ends and arrowheads hidden inside cards.
- Canvas text boxes live in Diagram.texts (not nodes) so they are never numbered, laid out, piped or seen as equipment; dotted lines are ordinary edges with dashed=true so they share pipe dots, routing and editing.
- Free dotted lines live in Diagram.lines (not edges) with two ends that snap to any point on a rendered pipe path (stored as edge id + fraction) or to equipment dots; grounded ends are re-read from the pipe path so they follow the pipe, and a line resting on a nitrogen-carrying pipe takes that pipe's green colour, derived from the pipe's live state rather than stored on the line.
- Hand-dragged pipe sections persist as DEdge.route corner points; PipeEdge re-pins the ends to live dots so the route stays square, and Straighten clears it.
- Keep NodeEditor, EdgeEditor (including SIZES), and AddEdgeDialog in their own airsketch component files, and useHistory in src/hooks/use-diagram-history.ts with its existing API; this separates editor concerns without changing behavior.
- Keep Editor's diagram library, file operations, and AI commands in use-diagram-library, use-diagram-files, and use-ai-commands hooks with their existing code and callback dependencies; this separates concerns without changing behavior.
- Keep canvas connections, selection/clipboard, and annotations in their named hooks, with canvas derivation and node dragging in supporting modules and unchanged markup in EditorView; the editor model wires these together without changing ref dispatch, effect order, or dependencies.

- Keep controlled click-by-click pipe drawing in use-manual-pipe and its pure geometry module; preview drafts remain outside the saved diagram until completion so cancellation is lossless and each run is one undo step.
