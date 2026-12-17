<script setup lang="ts">
import {
	formatCell,
	isBlankRow,
	planColumnFill,
	type CellValue,
	type ColumnFillPlan,
	type ColumnFillSource,
	type FieldSchema,
	type ReportedIssue,
	type RowId
} from "@nouxwell/tabula-core"
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch, type PropType } from "vue"
import ClearableInput from "./ClearableInput.vue"
import { FILL_TEXT, type GridLocale } from "./messages.js"
import type { GridSheet } from "./sheet.js"
import type TabulaGrid from "./TabulaGrid.vue"
import { previewKey, type GridTheme } from "./types.js"

/**
 * Fills a column from another, with one value, with numbers that count on or with a formula, into
 * its empty cells, every row shown or the cells selected. It says how many cells that is before
 * anything is written and, with `preview` bound to the grid's, shows them in place. A column whose
 * values may not repeat is checked as it would be, and the sheet's `check` adapter is asked as well.
 */
const props = defineProps({
	/** The grid it works on: its template ref. */
	grid: { type: Object as PropType<InstanceType<typeof TabulaGrid> | null>, default: null },
	/** The sheet drawn, from `createGridSheet`. */
	sheet: { type: Object as PropType<GridSheet>, required: true },
	locale: { type: String as PropType<GridLocale>, default: "tr" },
	theme: { type: String as PropType<GridTheme>, default: "light" }
})

const emit = defineEmits<{
	/** Closed, by its button, Escape or once it filled the column. */
	close: []
	/** What it did, to say to the user, such as "438 hücre dolduruldu.". */
	notice: [text: string]
}>()

/** What the cells would hold: bind it to the grid's `preview`. */
const preview = defineModel<ReadonlyMap<string, string> | undefined>("preview", { default: undefined })

const SOURCES = ["column", "value", "series", "formula"] as const
const SCOPES = ["empty", "shown", "selection"] as const
/** Cells shown ahead of being written: those in sight and well past them, not a file's every row. */
const PREVIEWED = 2000
/** Rows the backend is asked about before they are written; what is past them is asked after. */
const ASKED = 2000

type Source = (typeof SOURCES)[number]
type Scope = (typeof SCOPES)[number]

const words = computed(() => FILL_TEXT[props.locale])
const panel = ref<HTMLElement | null>(null)

// What is selected as it opens says which column and, when it is more than a cell, which rows.
const chosen = props.grid?.selectedCells() ?? []
const fields = computed(() => props.sheet.schema.fields.filter(field => field.editable && !field.formula))
const target = ref(
	[...new Set(chosen.map(cell => cell.field))].find(key => fields.value.some(field => field.key === key)) ??
		fields.value[0]?.key ??
		""
)
const source = ref<Source>("column")
const from = ref("")
const value = ref("")
const first = ref("")
const formula = ref("")
const scope = ref<Scope>(chosen.length > 1 && chosen.length < props.sheet.view.size ? "selection" : "empty")
/** Moves as the sheet does: the plan is made of what it holds now. */
const version = ref(0)

const field = computed<FieldSchema | null>(() =>
	props.sheet.schema.has(target.value) ? props.sheet.schema.field(target.value) : null
)
const options = computed(() => (field.value?.type === "options" && !field.value.multiple ? field.value.options : null))

function word(name: string, values: Readonly<Record<string, string>> = {}): string {
	return Object.entries(values).reduce(
		(text, [key, each]) => text.replace(`{${key}}`, each),
		words.value[name] ?? name
	)
}

function count(number: number): string {
	return number.toLocaleString(props.locale === "tr" ? "tr-TR" : "en-US")
}

/** "U · Barkod Numarası": a column by its letter, as the sheet heads it, and its name. */
function columnLabel(each: FieldSchema): string {
	const letter = props.grid?.columnsShown.find(column => column.key === each.key)?.letter

	return letter ? `${letter} · ${each.label}` : each.label
}

/** The rows shown that hold anything: an empty row of a blank sheet is not one to fill. */
const shownRows = computed<RowId[]>(() => {
	void version.value

	const { view, store, schema } = props.sheet

	return Array.from({ length: view.size }, (_, at) => view.rowIdAt(at)).filter(
		(rowId): rowId is RowId => rowId !== undefined && !isBlankRow(schema, key => store.get(rowId, key))
	)
})
const selectedRows = computed<RowId[]>(() => [
	...new Set(
		chosen.filter(cell => cell.field === target.value && props.sheet.store.has(cell.rowId)).map(cell => cell.rowId)
	)
])

/** Why the formula gives nothing for the first row, to put right as it is typed. */
const formulaProblem = ref<string | null>(null)

const given = computed<ColumnFillSource | null>(() => {
	switch (source.value) {
		case "column":
			return from.value ? { kind: "column", field: from.value } : null
		case "value":
			return value.value.trim() ? { kind: "value", text: value.value } : null
		case "series":
			return first.value.trim() ? { kind: "series", from: first.value } : null
		case "formula": {
			const text = formula.value.trim()
			const { grid } = props

			return text.length < 2 || !grid
				? null
				: {
						kind: "work",
						work: rowId => {
							const outcome = grid.workOut(rowId, target.value, text.startsWith("=") ? text : `=${text}`)

							return outcome.ok ? outcome.value : undefined
						}
					}
		}
	}

	return null
})

watch([formula, source, target, version], () => {
	const text = formula.value.trim()
	const row = shownRows.value[0]
	const outcome =
		source.value === "formula" && text.length > 1 && row !== undefined
			? props.grid?.workOut(row, target.value, text.startsWith("=") ? text : `=${text}`)
			: undefined

	formulaProblem.value = outcome && !outcome.ok ? outcome.text : null
})

function plan(rows: readonly RowId[], onlyEmpty: boolean): ColumnFillPlan | null {
	const { schema, store, settings } = props.sheet

	return given.value && field.value
		? planColumnFill({
				schema,
				store,
				settings,
				field: target.value,
				source: given.value,
				rowIds: rows,
				onlyEmpty,
				editable: (rowId, key) => props.grid?.canEdit(rowId, key) ?? true
			})
		: null
}

/** How many cells each choice of rows is about, whatever goes into them. */
const scopeCounts = computed<Readonly<Record<Scope, number>>>(() => {
	void version.value

	const { store } = props.sheet

	return {
		empty: shownRows.value.filter(rowId => store.get(rowId, target.value) === null).length,
		shown: shownRows.value.length,
		selection: selectedRows.value.length
	}
})
const made = computed<ColumnFillPlan | null>(() => {
	void version.value

	return plan(scope.value === "selection" ? selectedRows.value : shownRows.value, scope.value === "empty")
})
const writes = computed(() => made.value?.writes ?? [])
const replaces = computed(
	() => writes.value.filter(write => props.sheet.store.get(write.rowId, write.field) !== null).length
)

/** Rows whose value would stand in another row too, in a column where it may not. */
const repeated = computed<number | null>(() => {
	const unique = field.value?.rules.some(rule => rule.rule === "unique")

	if (!unique || writes.value.length === 0) {
		return null
	}

	const { store } = props.sheet
	const planned = new Map(writes.value.map(write => [write.rowId, write.value ?? null]))
	const rows = new Map<string, number>()
	const keyOf = (each: CellValue): string => JSON.stringify(each)

	for (const rowId of store.rowIds()) {
		const held = planned.has(rowId) ? (planned.get(rowId) ?? null) : store.get(rowId, target.value)

		if (held !== null) {
			rows.set(keyOf(held), (rows.get(keyOf(held)) ?? 0) + 1)
		}
	}

	return writes.value.filter(write => (rows.get(keyOf(write.value ?? null)) ?? 0) > 1).length
})

// ---- what the backend says of the values, before they are written
const asking = ref(false)
const answered = shallowRef<readonly ReportedIssue[] | null>(null)
let askTimer: ReturnType<typeof setTimeout> | null = null
let asked = 0

watch(
	writes,
	list => {
		const mine = ++asked
		const { checks, store } = props.sheet

		if (askTimer !== null) {
			clearTimeout(askTimer)
			askTimer = null
		}

		answered.value = null
		asking.value = checks !== null && checks.follows(target.value) && list.length > 0

		if (!asking.value || !checks) {
			return
		}

		askTimer = setTimeout(() => {
			const rows = list.slice(0, ASKED).map(write => ({
				rowId: write.rowId,
				values: { ...store.values(write.rowId), [write.field]: write.value ?? null }
			}))

			void checks
				.ask(rows)
				.then(found => {
					if (mine === asked) {
						answered.value = found
					}
				})
				// It is asked again once the values are in the cells.
				.catch(() => undefined)
				.finally(() => {
					if (mine === asked) {
						asking.value = false
					}
				})
		}, 350)
	},
	{ immediate: true }
)

// ---- the preview
watch(
	[writes, field],
	([list, to]) => {
		const { settings } = props.sheet

		preview.value =
			list.length === 0 || !to
				? undefined
				: new Map(
						list
							.slice(0, PREVIEWED)
							.map(write => [
								previewKey(write.rowId, write.field),
								formatCell(to, write.value ?? null, settings)
							])
					)
	},
	{ immediate: true }
)

// The column being filled is brought into sight, where the preview is.
watch(target, key => {
	const row = shownRows.value[0]

	if (row !== undefined) {
		props.grid?.showCell(row, key)
	}
})

function apply(): void {
	if (writes.value.length === 0) {
		return
	}

	const filled = writes.value.length

	props.sheet.store.setCells(writes.value, { origin: "fill" })
	emit("notice", word("done", { n: count(filled) }))
	emit("close")
}

const stop = props.sheet.store.subscribe(() => version.value++)
const stopView = props.sheet.view.subscribe(() => version.value++)

onMounted(() => void nextTick(() => panel.value?.querySelector<HTMLElement>("select")?.focus()))
onBeforeUnmount(() => {
	stop()
	stopView()
	asked++
	preview.value = undefined

	if (askTimer !== null) {
		clearTimeout(askTimer)
	}
})
</script>

<template>
	<section
		ref="panel"
		class="tabula-fill tabula-theme"
		:aria-label="word('title')"
		:data-tabula-theme="theme"
		@keydown.esc.stop.prevent="emit('close')"
	>
		<header class="tabula-fill-head">
			<h2 v-text="word('title')" />
			<button type="button" :aria-label="word('close')" :title="word('close')" @click="emit('close')">
				<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
			</button>
		</header>
		<!-- What is asked scrolls on a low screen; the buttons stay in sight. -->
		<div class="tabula-fill-body tabula-scroll">
			<label class="tabula-fill-field">
				<span v-text="word('target')" />
				<select v-model="target" class="tabula-fill-target">
					<option v-for="each in fields" :key="each.key" :value="each.key" v-text="columnLabel(each)" />
				</select>
			</label>
			<div class="tabula-fill-field">
				<span v-text="word('source')" />
				<span class="tabula-fill-kinds" role="group" :aria-label="word('source')">
					<button
						v-for="kind in SOURCES"
						:key="kind"
						type="button"
						:data-source="kind"
						:aria-pressed="source === kind"
						@click="source = kind"
						v-text="word(`source_${kind}`)"
					/>
				</span>
				<select
					v-if="source === 'column'"
					v-model="from"
					class="tabula-fill-from"
					:aria-label="word('source_column')"
					:class="{ 'is-unset': from === '' }"
				>
					<option value="" disabled v-text="word('pickColumn')" />
					<option
						v-for="each in sheet.schema.fields.filter(other => other.key !== target)"
						:key="each.key"
						:value="each.key"
						v-text="columnLabel(each)"
					/>
				</select>
				<select
					v-else-if="source === 'value' && options"
					v-model="value"
					:aria-label="word('value')"
					:class="{ 'is-unset': value === '' }"
				>
					<option value="" disabled v-text="word('value')" />
					<option
						v-for="option in options"
						:key="String(option.value)"
						:value="option.label"
						v-text="option.label"
					/>
				</select>
				<ClearableInput
					v-else-if="source === 'value'"
					v-model="value"
					:locale="locale"
					type="text"
					autocomplete="off"
					:aria-label="word('value')"
					:placeholder="word('value')"
				/>
				<template v-else-if="source === 'series'">
					<ClearableInput
						v-model="first"
						:locale="locale"
						type="text"
						autocomplete="off"
						:aria-label="word('series')"
						:placeholder="word('series')"
					/>
					<small v-text="word('seriesHint')" />
				</template>
				<template v-else>
					<ClearableInput
						v-model="formula"
						:locale="locale"
						type="text"
						autocomplete="off"
						spellcheck="false"
						:aria-label="word('formula')"
						:placeholder="word('formula')"
						:aria-invalid="formulaProblem !== null"
					/>
					<small :class="{ 'is-wrong': formulaProblem }" v-text="formulaProblem ?? word('formulaHint')" />
				</template>
			</div>
			<div class="tabula-fill-field" role="radiogroup" :aria-label="word('scope')">
				<span v-text="word('scope')" />
				<label
					v-for="each in SCOPES"
					:key="each"
					class="tabula-fill-scope"
					:class="{ 'is-chosen': scope === each, 'is-off': scopeCounts[each] === 0 }"
					:data-scope="each"
				>
					<input v-model="scope" type="radio" :value="each" :disabled="scopeCounts[each] === 0" />
					<span v-text="word(`scope_${each}`)" />
					<strong v-text="count(scopeCounts[each])" />
				</label>
			</div>
			<ul v-if="made" class="tabula-fill-says" role="status">
				<li v-if="repeated === 0" class="is-good" v-text="word('unique')" />
				<li v-else-if="repeated" class="is-bad" v-text="word('notUnique', { n: count(repeated) })" />
				<li v-if="asking" v-text="word('checking')" />
				<li v-else-if="answered && answered.length === 0" class="is-good" v-text="word('checked')" />
				<li
					v-else-if="answered"
					class="is-bad"
					v-text="word('found', { n: count(answered.length), message: answered[0]?.message ?? '' })"
				/>
				<li v-if="made.kept > 0" v-text="word('kept', { n: count(made.kept) })" />
				<li v-if="replaces > 0" class="is-bad" v-text="word('replaces', { n: count(replaces) })" />
				<li v-if="made.nothing.length > 0" v-text="word('nothing', { n: count(made.nothing.length) })" />
				<li v-if="made.locked > 0" v-text="word('locked', { n: count(made.locked) })" />
			</ul>
		</div>
		<footer class="tabula-fill-foot">
			<small v-if="writes.length > 0" v-text="word('preview')" />
			<span>
				<button type="button" @click="emit('close')" v-text="word('cancel')" />
				<button
					type="button"
					class="is-main"
					:disabled="writes.length === 0"
					@click="apply"
					v-text="writes.length > 0 ? word('apply', { n: count(writes.length) }) : word('applyNone')"
				/>
			</span>
		</footer>
	</section>
</template>

<style src="./theme.css"></style>

<style>
.tabula-fill {
	display: flex;
	flex-direction: column;
	gap: 12px;
	box-sizing: border-box;
	height: 100%;
	padding: 14px 0;
	background: var(--tabula-bg);
	color: var(--tabula-fg);
	font-size: calc(var(--tabula-font-size) + 1px);
}

.tabula-fill-head,
.tabula-fill-foot {
	padding: 0 16px;
}

.tabula-fill-body {
	display: flex;
	flex: 1;
	flex-direction: column;
	gap: 16px;
	min-height: 0;
	/* The focus ring of a box at the edge is not cut. */
	padding: 2px 16px;
	overflow-y: auto;
}

.tabula-fill-head {
	display: flex;
	flex: none;
	align-items: center;
	justify-content: space-between;
}

.tabula-fill-head h2 {
	margin: 0;
	font-size: 1.15em;
	font-weight: 600;
}

.tabula-fill button {
	font: inherit;
	cursor: pointer;
}

.tabula-fill-head button {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	width: 32px;
	height: 32px;
	padding: 0;
	border: 0;
	border-radius: var(--tabula-radius);
	background: transparent;
	color: var(--tabula-muted);
	transition: background-color 0.12s ease;
}

.tabula-fill-head button:hover {
	background: var(--tabula-hover-bg);
}

.tabula-fill-head svg {
	width: 16px;
	height: 16px;
	fill: none;
	stroke: currentColor;
	stroke-linecap: round;
	stroke-width: 2;
}

.tabula-fill-field {
	display: flex;
	flex: none;
	flex-direction: column;
	gap: 7px;
}

.tabula-fill-field > span:first-child {
	font-weight: 600;
}

.tabula-fill small {
	color: var(--tabula-muted);
	font-size: 0.9em;
	line-height: 1.4;
}

.tabula-fill small.is-wrong {
	color: var(--tabula-required);
}

.tabula-fill select,
.tabula-fill-field input:not([type="radio"]) {
	box-sizing: border-box;
	width: 100%;
	height: 36px;
	padding: 0 10px;
	border: 1px solid var(--tabula-head-line);
	border-radius: var(--tabula-radius);
	outline: none;
	background: var(--tabula-bg);
	color: inherit;
	font: inherit;
	transition: border-color 0.12s ease;
}

.tabula-fill select {
	cursor: pointer;
}

.tabula-fill select.is-unset {
	color: var(--tabula-muted);
}

.tabula-fill select:focus-visible,
.tabula-fill-field input:not([type="radio"]):focus {
	border-color: var(--tabula-accent);
	box-shadow: 0 0 0 2px color-mix(in srgb, var(--tabula-accent) 18%, transparent);
}

.tabula-fill-kinds {
	display: grid;
	grid-template-columns: 1fr 1fr;
	gap: 2px;
	padding: 2px;
	border-radius: calc(var(--tabula-radius) + 2px);
	background: var(--tabula-hover-bg);
}

.tabula-fill-kinds button {
	height: 30px;
	padding: 0 8px;
	border: 0;
	border-radius: var(--tabula-radius);
	background: transparent;
	color: var(--tabula-muted);
	transition:
		background-color 0.15s ease,
		color 0.15s ease;
}

.tabula-fill-kinds button[aria-pressed="true"] {
	background: var(--tabula-bg);
	box-shadow: 0 1px 2px rgb(0 0 0 / 14%);
	color: var(--tabula-fg);
	font-weight: 600;
}

.tabula-fill-scope {
	display: flex;
	align-items: center;
	gap: 10px;
	min-height: 38px;
	padding: 0 12px;
	border: 1px solid var(--tabula-head-line);
	border-radius: var(--tabula-radius);
	cursor: pointer;
	transition:
		background-color 0.12s ease,
		border-color 0.12s ease;
}

.tabula-fill-scope:hover {
	background: var(--tabula-hover-bg);
}

.tabula-fill-scope.is-chosen {
	border-color: var(--tabula-accent);
	background: var(--tabula-range-bg);
}

.tabula-fill-scope.is-off {
	opacity: 0.5;
	cursor: default;
}

.tabula-fill-scope input {
	flex: none;
	width: 16px;
	height: 16px;
	margin: 0;
	accent-color: var(--tabula-accent-text);
	cursor: inherit;
}

.tabula-fill-scope strong {
	margin-left: auto;
	font-variant-numeric: tabular-nums;
}

.tabula-fill-says {
	display: flex;
	flex: none;
	flex-direction: column;
	gap: 7px;
	margin: 0;
	padding: 11px 13px;
	border: 1px solid var(--tabula-line);
	border-radius: var(--tabula-radius);
	background: var(--tabula-bg-alt);
	color: var(--tabula-muted);
	line-height: 1.4;
	list-style: none;
}

.tabula-fill-says:empty {
	display: none;
}

.tabula-fill-says .is-good {
	color: var(--tabula-success-mark);
}

.tabula-fill-says .is-bad {
	color: var(--tabula-required);
}

.tabula-fill-foot {
	display: flex;
	flex: none;
	flex-direction: column;
	gap: 10px;
	padding-top: 10px;
	border-top: 1px solid var(--tabula-line);
}

.tabula-fill-foot span {
	display: flex;
	justify-content: flex-end;
	gap: 8px;
}

.tabula-fill-foot button {
	height: 36px;
	padding: 0 14px;
	border: 1px solid var(--tabula-head-line);
	border-radius: var(--tabula-radius);
	background: var(--tabula-bg);
	color: inherit;
	transition:
		background-color 0.12s ease,
		opacity 0.12s ease;
}

.tabula-fill-foot button:hover:not(:disabled) {
	background: var(--tabula-hover-bg);
}

.tabula-fill-foot button.is-main {
	border-color: transparent;
	background: var(--tabula-accent-text);
	color: var(--tabula-bg);
	font-weight: 600;
}

.tabula-fill-foot button.is-main:hover:not(:disabled) {
	background: var(--tabula-accent-text);
	opacity: 0.9;
}

.tabula-fill-foot button:disabled {
	opacity: 0.45;
	cursor: default;
}

.tabula-fill button:focus-visible {
	outline: 2px solid var(--tabula-accent);
	outline-offset: 1px;
}

@media (pointer: coarse) {
	.tabula-fill select,
	.tabula-fill-field input:not([type="radio"]),
	.tabula-fill-scope,
	.tabula-fill-kinds button,
	.tabula-fill-foot button {
		min-height: 44px;
		font-size: 16px;
	}

	.tabula-fill-head button {
		width: 44px;
		height: 44px;
	}
}

@media (prefers-reduced-motion: reduce) {
	.tabula-fill * {
		transition: none;
	}
}
</style>
