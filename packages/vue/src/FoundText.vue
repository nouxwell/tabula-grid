<script setup lang="ts">
import { computed } from "vue"

/** Text with the part of it a search found marked, every time it is there. */
const props = defineProps({
	text: { type: String, required: true },
	/** What was searched for; nothing is marked without it. */
	query: { type: String, default: "" },
	/** Writes a text as it is compared, such as in small letters. */
	fold: { type: Function, required: true }
})

const pieces = computed<{ readonly text: string; readonly found: boolean }[]>(() => {
	const { text, query } = props
	const source = String(props.fold(text))

	// Small letters of a text can be more than it has, and the places would not be the text's own.
	if (query === "" || source.length !== text.length) {
		return [{ text, found: false }]
	}

	const made: { text: string; found: boolean }[] = []
	let at = 0

	for (let next = source.indexOf(query); next >= 0; next = source.indexOf(query, at)) {
		made.push(
			{ text: text.slice(at, next), found: false },
			{ text: text.slice(next, next + query.length), found: true }
		)
		at = next + query.length
	}

	made.push({ text: text.slice(at), found: false })

	return made.filter(piece => piece.text !== "")
})
</script>

<template>
	<template v-for="(piece, index) in pieces" :key="index">
		<mark v-if="piece.found" class="tabula-found" v-text="piece.text" />
		<template v-else>{{ piece.text }}</template>
	</template>
</template>

<style>
.tabula-found {
	border-radius: 2px;
	background: color-mix(in srgb, var(--tabula-accent) 24%, transparent);
	color: inherit;
}
</style>
