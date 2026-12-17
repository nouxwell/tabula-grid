<script setup lang="ts">
import { computed, type PropType } from "vue"
import { ARRIVING_TEXT, type GridLocale } from "./messages.js"
import type { ArrivingRows } from "./types.js"

/**
 * How far the rest of a sheet's rows has come, in a line: "Satırlar geliyor: 5.000 / 20.602", with a
 * bar under it. When they stopped coming, what is missing and a button to go on.
 */
const props = defineProps({
	rows: { type: Object as PropType<ArrivingRows>, required: true },
	locale: { type: String as PropType<GridLocale>, default: "tr" }
})

const emit = defineEmits<{
	/** The rest is asked for again, from where it stopped. */
	resume: []
}>()

const words = computed(() => ARRIVING_TEXT[props.locale])
const said = computed(() => {
	const { failed, refreshing } = props.rows

	return words.value[refreshing ? (failed ? "refreshFailed" : "refreshing") : failed ? "failed" : "coming"]
})
const share = computed(() => (props.rows.total > 0 ? Math.min(1, props.rows.done / props.rows.total) : 0))

function count(value: number): string {
	return value.toLocaleString(props.locale === "tr" ? "tr-TR" : "en-US")
}
</script>

<template>
	<div class="tabula-arriving" :class="{ 'is-failed': rows.failed }" :title="words.waiting">
		<!-- The count goes up many times: a reader hears the words once, and the bar says the rest. -->
		<span role="status" v-text="said" />
		<span class="tabula-arriving-count" v-text="`${count(rows.done)} / ${count(rows.total)}`" />
		<button v-if="rows.failed" type="button" @click="emit('resume')" v-text="words.resume" />
		<span
			class="tabula-arriving-bar"
			role="progressbar"
			:aria-label="said"
			:aria-valuenow="Math.round(share * 100)"
			aria-valuemin="0"
			aria-valuemax="100"
		>
			<i :style="{ transform: `scaleX(${share})` }" />
		</span>
	</div>
</template>

<style>
/* Held at the tools' right end, over those that scroll under it. */
.tabula-arriving {
	position: sticky;
	right: 0;
	display: inline-flex;
	flex: none;
	align-items: center;
	gap: 6px;
	box-sizing: border-box;
	height: 32px;
	margin-left: auto;
	padding: 0 10px;
	overflow: hidden;
	border-radius: var(--tabula-radius);
	background: var(--tabula-info-bg);
	color: var(--tabula-fg);
	font-size: 0.93em;
	white-space: nowrap;
}

.tabula-arriving.is-failed {
	background: var(--tabula-error-bg);
}

.tabula-arriving-count {
	font-variant-numeric: tabular-nums;
	font-weight: 600;
}

.tabula-arriving button {
	height: 24px;
	padding: 0 9px;
	border: 1px solid var(--tabula-head-line);
	border-radius: var(--tabula-radius);
	background: var(--tabula-bg);
	color: inherit;
	font: inherit;
	cursor: pointer;
	transition: background-color 0.15s ease;
}

.tabula-arriving button:hover {
	background: var(--tabula-hover-bg);
}

.tabula-arriving button:focus-visible {
	outline: 2px solid var(--tabula-accent);
	outline-offset: 1px;
}

.tabula-arriving-bar {
	position: absolute;
	right: 0;
	bottom: 0;
	left: 0;
	height: 2px;
}

.tabula-arriving-bar i {
	display: block;
	height: 100%;
	background: var(--tabula-accent);
	transform-origin: left;
	transition: transform 0.25s ease;
}

@media (pointer: coarse) {
	.tabula-arriving,
	.tabula-arriving button {
		height: 44px;
	}
}

@media (prefers-reduced-motion: reduce) {
	.tabula-arriving-bar i,
	.tabula-arriving button {
		transition: none;
	}
}
</style>
