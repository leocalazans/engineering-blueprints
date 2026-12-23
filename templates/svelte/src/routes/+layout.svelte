<script lang="ts">
  import { onMount, type Snippet } from 'svelte';

  // AETHER (aether-ds): tokens e estilos dos hosts entram no bundle (SSR ok).
  // O registro dos elementos aet-* é só no browser: custom elements não
  // existem no servidor, então o import do JS é dinâmico no onMount.
  import 'aether-ds/css';
  import 'aether-ds/components.css';
  import '../styles.css';

  let { children }: { children: Snippet } = $props();

  onMount(async () => {
    await import('aether-ds');
  });
</script>

{@render children()}
