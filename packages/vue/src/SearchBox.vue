<script setup lang="ts">
import { onBeforeUnmount, ref, watch, type PropType } from "vue"
import ClearableInput from "./ClearableInput.vue"
import type { GridLocale } from "./messages.js"

/**
 * The box over a list that is searched as it is typed in. What it is searched for, `v-model`, follows
 * once the typing pauses, in small letters; `v-model:text` is what stands in it. The glass looks about
 * in between, and the box widens while it is typed in.
 */
const props = defineProps({
	placeholder: { type: String, required: true },
	locale: { type: String as PropType<GridLocale>, default: "tr" }
})

/** Milliseconds after the last letter before the list is searched. */
const DELAY = 150

const asked = defineModel<string>({ default: "" })
const text = defineModel<string>("text", { default: "" })
const waiting = ref(false)
let timer: ReturnType<typeof setTimeout> | undefined

function take(): void {
	waiting.value = false
	asked.value = text.value.trim().toLocaleLowerCase(props.locale)
}

watch(text, typed => {
	clearTimeout(timer)

	// Emptied, the whole list comes back at once.
	if (typed.trim() === "") {
		take()
	} else {
		waiting.value = true
		timer = setTimeout(take, DELAY)
	}
})
onBeforeUnmount(() => clearTimeout(timer))
</script>

<template>
	<span class="tabula-search" :class="{ 'is-searching': waiting }">
		<svg viewBox="0 0 24 24" aria-hidden="true">
			<circle cx="10.5" cy="10.5" r="6.5" />
			<path d="m20 20-4.800-4.800" />
		</svg>
		<ClearableInput
			v-model="text"
			type="search"
			class="tabula-search-box"
			:placeholder="placeholder"
			:aria-label="placeholder"
			:locale="locale"
		/>
	</span>
</template>

<style>
.tabula-search {
	position: relative;
	display: inline-flex;
	align-items: center;
	width: 240px;
	max-width: 100%;
	transition: width 0.22s cubic-bezier(0.3, 0.7, 0.3, 1);
}

/* Room for what is typed, while it is. */
.tabula-search:focus-within {
	width: 300px;
}

.tabula-search > svg {
	position: absolute;
	left: 10px;
	z-index: 1;
	width: 15px;
	height: 15px;
	fill: none;
	stroke: currentColor;
	stroke-linecap: round;
	stroke-width: 2;
	color: var(--tabula-muted);
	pointer-events: none;
	transition: color 0.15s ease;
}

.tabula-search:focus-within > svg {
	color: var(--tabula-accent-text);
}

.tabula-search.is-searching > svg {
	animation: tabula-seek 0.6s linear infinite;
}

@keyframes tabula-seek {
	0%,
	100% {
		transform: translate(0, -1.5px);
	}

	25% {
		transform: translate(1.5px, 0);
	}

	50% {
		transform: translate(0, 1.5px);
	}

	75% {
		transform: translate(-1.5px, 0);
	}
}

.tabula-search .tabula-clearable {
	flex: 1;
}

.tabula-search-box {
	box-sizing: border-box;
	width: 100%;
	height: 32px;
	padding: 0 10px 0 32px;
	border: 1px solid var(--tabula-head-line);
	border-radius: var(--tabula-radius);
	outline: none;
	background: var(--tabula-bg);
	color: var(--tabula-fg);
	font: inherit;
	transition: border-color 0.15s ease;
}

.tabula-search-box:hover,
.tabula-search-box:focus {
	border-color: var(--tabula-accent);
}

@media (max-width: 640px) {
	.tabula-search,
	.tabula-search:focus-within {
		width: 100%;
	}
}

/* A phone zooms in on a field with smaller text than this. */
@media (pointer: coarse) {
	.tabula-search-box {
		height: 44px;
		font-size: 16px;
	}
}

@media (prefers-reduced-motion: reduce) {
	.tabula-search,
	.tabula-search > svg,
	.tabula-search-box {
		animation: none;
		transition: none;
	}
}
</style>
