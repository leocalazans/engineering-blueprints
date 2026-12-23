import { createApp } from "vue";

// AETHER (aether-ds): tokens, estilos dos hosts e registro dos elementos aet-*.
// A linguagem/tema/densidade são os atributos data-aether-* do index.html.
import "aether-ds/css";
import "aether-ds/components.css";
import "aether-ds";

import App from "./App.vue";
import "./styles.css";

createApp(App).mount("#app");
