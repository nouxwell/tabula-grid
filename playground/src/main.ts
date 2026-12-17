import { createApp } from "vue"
import App from "./App.vue"
import WorkspacePage from "./WorkspacePage.vue"

createApp(new URLSearchParams(location.search).has("workspace") ? WorkspacePage : App).mount("#app")
