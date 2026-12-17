<script setup lang="ts">
import { ref, type PropType } from "vue"
import { CLEAR_TEXT, type GridLocale } from "./messages.js"

/**
 * A text box with a × that empties it, there while it holds something. Every box the package draws
 * to type in is one of these, so they clear alike. Attributes and listeners go to the input itself;
 * emptied, it keeps the keyboard.
 */
defineOptions({ inheritAttrs: false })

defineProps({
	locale: { type: String as PropType<GridLocale>, default: "tr" }
})

const emit = defineEmits<{
	/** The × was pressed: the text is gone. */
	clear: []
}>()

const text = defineModel<string>({ default: "" })
const input = ref<HTMLInputElement | null>(null)

function clear(): void {
	text.value = ""
	emit("clear")
	input.value?.focus()
}

defineExpose({
	/** The input element, for what a page does with one. */
	input,
	focus: (options?: FocusOptions) => input.value?.focus(options),
	select: () => input.value?.select()
})
</script>

<template>
	<span class="tabula-clearable" :class="{ 'is-filled': text !== '' }">
		<input v-bind="$attrs" ref="input" v-model="text" />
		<!-- Pressed without taking the keyboard from the box; Tab passes it by, as the keys clear too. -->
		<button
			v-if="text !== ''"
			type="button"
			class="tabula-clear"
			tabindex="-1"
			:aria-label="CLEAR_TEXT[locale]"
			:title="CLEAR_TEXT[locale]"
			@mousedown.prevent
			@click="clear"
		>
			<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7 7 17" /></svg>
		</button>
	</span>
</template>

<style>
.tabula-clearable {
	position: relative;
	display: inline-flex;
	align-items: center;
	min-width: 0;
}

.tabula-clearable input {
	flex: 1;
	min-width: 0;
}

.tabula-clearable.is-filled input {
	padding-right: 26px;
}

/* A browser draws a × of its own in a search box. */
.tabula-clearable input[type="search"]::-webkit-search-cancel-button {
	display: none;
}

.tabula-clear {
	position: absolute;
	right: 4px;
	display: inline-flex;
	align-items: center;
	justify-content: center;
	width: 20px;
	height: 20px;
	padding: 0;
	border: 0;
	border-radius: var(--tabula-radius-small);
	background: transparent;
	color: var(--tabula-muted);
	cursor: pointer;
	animation: tabula-clear-in 0.12s ease-out;
	transition:
		background-color 0.12s ease,
		color 0.12s ease;
}

.tabula-clear:hover {
	background: var(--tabula-hover-bg);
	color: var(--tabula-fg);
}

.tabula-clear svg {
	width: 14px;
	height: 14px;
	fill: none;
	stroke: currentColor;
	stroke-linecap: round;
	stroke-width: 2;
}

@keyframes tabula-clear-in {
	from {
		opacity: 0;
		transform: scale(0.7);
	}
}

@media (pointer: coarse) {
	.tabula-clearable.is-filled input {
		padding-right: 44px;
	}

	.tabula-clear {
		right: 0;
		width: 44px;
		height: 100%;
	}
}

@media (prefers-reduced-motion: reduce) {
	.tabula-clear {
		animation: none;
		transition: none;
	}
}
</style>
