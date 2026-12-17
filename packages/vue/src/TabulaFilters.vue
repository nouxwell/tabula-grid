<script setup lang="ts">
import {
	distinctValues,
	editText,
	formatCell,
	VALUE_SETTINGS,
	type CellValue,
	type ColumnCondition,
	type ColumnFilters,
	type FieldSchema,
	type ModuleSchema,
	type RowStore,
	type ValueSettings
} from "@nouxwell/tabula-core"
import { computed, toRaw, type PropType } from "vue"
import { FILTERS_TEXT, type GridLocale } from "./messages.js"
import type { GridTheme } from "./types.js"

/**
 * The filters in use, as a strip over the sheet: each column's with what it keeps, taken off one by
 * one or all together, and how many rows they leave. Drawn only while there is one, so that rows
 * left out are never left out unseen. Bind `filters` to the grid's.
 */
const props = defineProps({
	store: { type: Object as PropType<RowStore>, required: true },
	schema: { type: Object as PropType<ModuleSchema>, required: true },
	/** The rows shown and all of them: the grid's `rows`. Left out, not said. */
	rows: {
		type: Object as PropType<{ readonly shown: number; readonly total: number } | null>,
		default: null
	},
	valueSettings: { type: Object as PropType<ValueSettings>, default: () => VALUE_SETTINGS.tr },
	locale: { type: String as PropType<GridLocale>, default: "tr" },
	theme: { type: String as PropType<GridTheme>, default: "light" }
})

const filters = defineModel<ColumnFilters>("filters", { default: () => ({}) })

/** How many of the values kept a filter names before it counts the rest. */
const NAMED = 2
/** How long a value may be before it is cut. */
const LONGEST = 24

const words = computed(() => FILTERS_TEXT[props.locale])
const chips = computed(() =>
	Object.entries(filters.value).flatMap(([key, condition]) => {
		const schema = toRaw(props.schema)

		return schema.has(key)
			? [{ key, label: schema.field(key).label, text: describe(schema.field(key), condition) }]
			: []
	})
)

function word(name: string, values: Readonly<Record<string, string>> = {}): string {
	return Object.entries(values).reduce(
		(text, [key, value]) => text.replace(`{${key}}`, value),
		words.value[name] ?? name
	)
}

function count(value: number): string {
	return value.toLocaleString(props.locale === "tr" ? "tr-TR" : "en-US")
}

/** What a filter keeps, in words: "Profil, Rulman +3", "10 ve üstü". */
function describe(field: FieldSchema, condition: ColumnCondition): string {
	if (condition.kind === "range") {
		const bound = (value: string | null): string =>
			value === null ? "" : editText(field, value, props.valueSettings)
		const from = bound(condition.from)
		const to = bound(condition.to)

		return from && to ? word("between", { from, to }) : from ? word("from", { from }) : word("to", { to })
	}

	if (condition.keys.length === 0) {
		return word("none")
	}

	// The keys say which values; how they are written is read off a row that holds one.
	const store = toRaw(props.store)
	const kept = new Set(condition.keys)
	const { values } = distinctValues(store, field, store.rowIds(), { locale: props.locale })
	const names = values
		.filter(entry => kept.has(entry.key))
		.map(entry => (entry.key === "" ? word("empty") : short(written(field, entry.value))))
	const rest = condition.keys.length - Math.min(NAMED, names.length)

	return [names.slice(0, NAMED).join(", "), rest > 0 ? word("more", { n: count(rest) }) : ""]
		.filter(Boolean)
		.join(" ")
}

function written(field: FieldSchema, value: CellValue): string {
	// A multi-select column lists its options one by one: each written as a cell holding it alone.
	const one = field.type === "options" && field.multiple && !Array.isArray(value) ? ([value] as CellValue) : value

	return formatCell(field, one, props.valueSettings)
}

function short(text: string): string {
	return text.length > LONGEST ? `${text.slice(0, LONGEST - 1)}…` : text
}

function remove(key: string): void {
	filters.value = Object.freeze(Object.fromEntries(Object.entries(filters.value).filter(([each]) => each !== key)))
}

function removeAll(): void {
	filters.value = Object.freeze({})
}
</script>

<template>
	<div
		v-if="chips.length > 0"
		class="tabula-filters tabula-theme"
		role="group"
		:aria-label="word('title')"
		:data-tabula-theme="theme"
	>
		<strong
			v-if="rows"
			class="tabula-filters-rows"
			role="status"
			v-text="word('rows', { shown: count(rows.shown), total: count(rows.total) })"
		/>
		<TransitionGroup name="tabula-filters" tag="span" class="tabula-filters-list">
			<span v-for="chip in chips" :key="chip.key" class="tabula-filters-chip">
				<span>
					<b v-text="`${chip.label}:`" />
					{{ chip.text }}
				</span>
				<button
					type="button"
					:aria-label="`${word('remove')}: ${chip.label}`"
					:title="word('remove')"
					@click="remove(chip.key)"
				>
					<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7 7 17" /></svg>
				</button>
			</span>
		</TransitionGroup>
		<button type="button" class="tabula-filters-all" @click="removeAll" v-text="word('removeAll')" />
	</div>
</template>

<style src="./theme.css"></style>

<style>
.tabula-filters {
	display: flex;
	flex: none;
	align-items: center;
	gap: 10px;
	min-width: 0;
	padding: 6px 12px;
	background: var(--tabula-bg);
	color: var(--tabula-fg);
}

.tabula-filters-rows {
	flex: none;
	font-variant-numeric: tabular-nums;
}

.tabula-filters-list {
	display: flex;
	flex: 1;
	flex-wrap: wrap;
	gap: 6px;
	min-width: 0;
}

.tabula-filters-chip {
	display: inline-flex;
	align-items: center;
	gap: 2px;
	max-width: 100%;
	height: 28px;
	padding: 0 2px 0 10px;
	border-radius: var(--tabula-radius);
	background: var(--tabula-info-bg);
	color: var(--tabula-info-text);
}

.tabula-filters-chip > span {
	min-width: 0;
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.tabula-filters-chip b {
	font-weight: 600;
}

.tabula-filters button {
	border: 0;
	background: transparent;
	color: inherit;
	font: inherit;
	cursor: pointer;
}

.tabula-filters-chip button {
	display: inline-flex;
	flex: none;
	align-items: center;
	justify-content: center;
	width: 24px;
	height: 24px;
	padding: 0;
	border-radius: var(--tabula-radius-small);
	transition: background-color 0.12s ease;
}

.tabula-filters-chip button:hover {
	background: color-mix(in srgb, var(--tabula-info) 18%, transparent);
}

.tabula-filters-chip svg {
	width: 14px;
	height: 14px;
	fill: none;
	stroke: currentColor;
	stroke-linecap: round;
	stroke-width: 2;
}

.tabula-filters .tabula-filters-all {
	flex: none;
	height: 28px;
	padding: 0 8px;
	border-radius: var(--tabula-radius);
	color: var(--tabula-accent-text);
	font-weight: 600;
	transition: background-color 0.12s ease;
}

.tabula-filters .tabula-filters-all:hover {
	background: var(--tabula-hover-bg);
}

.tabula-filters button:focus-visible {
	outline: 2px solid var(--tabula-accent);
	outline-offset: -2px;
}

.tabula-filters-enter-active,
.tabula-filters-leave-active {
	transition:
		opacity 0.15s ease,
		transform 0.15s ease;
}

.tabula-filters-enter-from,
.tabula-filters-leave-to {
	opacity: 0;
	transform: scale(0.94);
}

/* Narrow: the filters in a row of their own, which scrolls sideways. */
@media (max-width: 640px) {
	.tabula-filters {
		flex-wrap: wrap;
		justify-content: space-between;
		gap: 4px 10px;
	}

	.tabula-filters-list {
		flex-basis: 100%;
		flex-wrap: nowrap;
		order: 1;
		overflow-x: auto;
		scrollbar-width: none;
	}

	.tabula-filters-chip {
		flex: none;
	}
}

@media (pointer: coarse) {
	.tabula-filters-chip,
	.tabula-filters .tabula-filters-all {
		height: 44px;
	}

	.tabula-filters-chip button {
		width: 40px;
		height: 44px;
	}
}

@media (prefers-reduced-motion: reduce) {
	.tabula-filters button,
	.tabula-filters-enter-active,
	.tabula-filters-leave-active {
		transition: none;
	}
}
</style>
