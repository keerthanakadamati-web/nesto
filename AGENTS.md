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

- Shared signed-in navigation lives in the authenticated layout using the existing sidebar primitives; all signed-in pages inherit it without altering their actions or guards.
- Navigation uses the existing session role only for display and links only to existing destinations; unavailable pages stay disabled to avoid introducing functionality.
