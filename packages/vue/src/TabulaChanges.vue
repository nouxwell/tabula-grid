<script setup lang="ts">
import {
	formatCell,
	isBlankRow,
	type CellChange,
	type CellValue,
	type FieldSchema,
	type RowId
} from "@nouxwell/tabula-core"
import { computed, nextTick, onBeforeUnmount, ref, watch, type PropType } from "vue"
import ButtonSwitch, { type SwitchItem } from "./ButtonSwitch.vue"
import FoundText from "./FoundText.vue"
import { useLeaving } from "./leaving.js"
import { CHANGES_TEXT, type GridLocale } from "./messages.js"
import ScrollThumbs from "./ScrollThumbs.vue"
import SearchBox from "./SearchBox.vue"
import type { GridSheet } from "./sheet.js"
import type { GridTheme } from "./types.js"

/**
 * What the user changed, as a list to look over before it is sent: each cell with what it held and
 * what it holds, by column or all together, each one put back with a press. A row added is one line.
 * A press on a line says which cell it is, for the page to go to it. Typing in its box leaves the
 * lines that hold the text, which can then be put back at once.
 *
 * Lines that come, go and close up as the list is narrowed move rather than jump, and what a search
 * found is marked in them.
 *
 * The header stands over the list rather than sticking inside it, so it is there however far the
 * list is scrolled.
 */
const props = defineProps({
	/** The sheet, from `createGridSheet`. */
	sheet: { type: Object as PropType<GridSheet>, required: true },
	/** The field that names a row, such as its code. The schema's first by default. */
	nameField: { type: String, default: undefined },
	/** A field that says more of a row, such as its description, written under its name and searched too. */
	detailField: { type: String, default: undefined },
	/** Only the rows this keeps, such as those to be sent. Left out, every row changed. */
	keep: { type: Function as PropType<(rowId: RowId) => boolean>, default: undefined },
	/** Cells left out of the list, such as those asked about elsewhere. */
	leaveOut: { type: Array as PropType<readonly ListedCell[]>, default: () => [] },
	locale: { type: String as PropType<GridLocale>, default: "tr" },
	theme: { type: String as PropType<GridTheme>, default: "light" }
})

const emit = defineEmits<{
	/** A line was pressed: the cell it is about. */
	select: [rowId: RowId, field: string]
}>()

/** How many lines are drawn at a time; the next ones come as the list is scrolled. */
const PAGE = 100
/** Lines coming in follow each other by a moment, up to this many; the rest come with the last. */
const STEPS = 10
/** A value longer than this is cut in the list, and whole in its tooltip. */
const LONG = 60
/** The strip beside the list its scroll bar is in. */
const LANE = 12

interface Line {
	readonly rowId: RowId
	readonly field: string
	readonly name: string
	readonly detail: string
	readonly column: string
	readonly before: string
	readonly after: string
	readonly added: boolean
}

interface ListedCell {
	readonly rowId: RowId
	readonly field: string
}

const keyOf = (cell: ListedCell): string => `${cell.rowId}|${cell.field}`
const words = computed(() => CHANGES_TEXT[props.locale])
const version = ref(0)
const column = ref<string | null>(null)
const query = ref("")
/** What the list is searched for: `query`, in small letters, once the typing pauses. */
const asked = ref("")
const list = ref<HTMLElement | null>(null)
/** Whether the list is longer than its room, and has a bar. */
const tall = ref(false)
const drawn = ref(PAGE)
const stop = props.sheet.changes.subscribe(() => version.value++)

let sizes: ResizeObserver | null = null

onBeforeUnmount(() => {
	stop()
	sizes?.disconnect()
})

function measure(): void {
	tall.value = list.value !== null && list.value.scrollHeight - list.value.clientHeight >= 1
}

watch(list, element => {
	sizes?.disconnect()
	sizes = element ? new ResizeObserver(measure) : null
	sizes?.observe(element!)
	measure()
})

function word(name: string, values: Readonly<Record<string, string>> = {}): string {
	return Object.entries(values).reduce(
		(text, [key, value]) => text.replace(`{${key}}`, value),
		words.value[name] ?? name
	)
}

function count(value: number): string {
	return value.toLocaleString(props.locale === "tr" ? "tr-TR" : "en-US")
}

function written(field: FieldSchema, value: CellValue): string {
	return formatCell(field, value, props.sheet.settings) || word("empty")
}

const cells = computed<CellChange[]>(() => {
	void version.value

	const { changes, schema, store } = props.sheet
	const out = new Set(props.leaveOut.map(keyOf))
	const blank = new Map<RowId, boolean>()

	// A row added that holds only the schema's defaults is not sent, so it is not read out either.
	const isBlank = (rowId: RowId): boolean => {
		if (!blank.has(rowId)) {
			blank.set(
				rowId,
				isBlankRow(schema, key => store.get(rowId, key))
			)
		}

		return blank.get(rowId) === true
	}

	return changes
		.cells()
		.filter(
			cell => !out.has(keyOf(cell)) && (props.keep?.(cell.rowId) ?? true) && !(cell.added && isBlank(cell.rowId))
		)
})

const lines = computed<Line[]>(() => {
	const { schema, store } = props.sheet
	const name = schema.field(props.nameField ?? schema.fields[0]?.key ?? "")
	const detail = props.detailField && schema.has(props.detailField) ? schema.field(props.detailField) : null
	const added = new Map<RowId, number>()

	for (const cell of cells.value) {
		if (cell.added) {
			added.set(cell.rowId, (added.get(cell.rowId) ?? 0) + 1)
		}
	}

	const seen = new Set<RowId>()

	return cells.value.flatMap((cell): Line[] => {
		const field = schema.field(cell.field)
		const line = {
			rowId: cell.rowId,
			field: cell.field,
			name: written(name, store.get(cell.rowId, name.key)),
			detail: detail ? formatCell(detail, store.get(cell.rowId, detail.key), props.sheet.settings) : ""
		}

		if (!cell.added) {
			return [
				{
					...line,
					column: field.label,
					before: written(field, cell.before),
					after: written(field, cell.after),
					added: false
				}
			]
		}

		if (seen.has(cell.rowId)) {
			return []
		}

		seen.add(cell.rowId)

		return [
			{
				...line,
				column: word("added"),
				before: "",
				after: word("values", { n: count(added.get(cell.rowId) ?? 0) }),
				added: true
			}
		]
	})
})

/** Each column changed and how many of its cells, in the sheet's order; rows added are apart. */
const columns = computed(() => {
	const counts = new Map<string, number>()

	for (const cell of cells.value) {
		if (!cell.added) {
			counts.set(cell.field, (counts.get(cell.field) ?? 0) + 1)
		}
	}

	return props.sheet.schema.fields
		.filter(field => counts.has(field.key))
		.map(field => ({ key: field.key, label: field.label, count: counts.get(field.key) ?? 0 }))
})
/** Text as it is compared: "İ" and "i", "I" and "ı" are each other's in Turkish alone. */
function folded(text: string): string {
	return text.toLocaleLowerCase(props.locale)
}

const kept = computed(() =>
	lines.value.filter(
		line =>
			(column.value === null || (!line.added && line.field === column.value)) &&
			(asked.value === "" ||
				[line.name, line.detail, line.column, line.before, line.after].some(text =>
					folded(text).includes(asked.value)
				))
	)
)
const shown = computed(() => kept.value.slice(0, drawn.value))
/** What the button over the list puts back, when the list is narrowed to less than everything. */
const restoreAll = computed<{ readonly kind: string; readonly label: string } | null>(() => {
	if (kept.value.length === 0) {
		return null
	}

	if (asked.value !== "") {
		return { kind: "found", label: word("restoreFound", { n: count(kept.value.length) }) }
	}

	return column.value !== null ? { kind: "column", label: word("restoreColumn") } : null
})
const choices = computed<SwitchItem[]>(() => [
	{ key: "all", name: word("all"), count: count(lines.value.length) },
	...(columns.value.length > 1
		? columns.value.map(each => ({
				key: `column:${each.key}`,
				name: each.label,
				count: count(each.count),
				column: each.key
			}))
		: [])
])
const chosen = computed(() => (column.value !== null ? `column:${column.value}` : "all"))

function choose(key: string): void {
	column.value = key.startsWith("column:") ? key.slice("column:".length) : null
}

watch([column, asked], () => {
	drawn.value = PAGE

	if (list.value) {
		list.value.scrollTop = 0
	}
})

/** More lines drawn as the list is scrolled are simply there. */
const growing = ref(false)
const { beforeLeave } = useLeaving(list, ".tabula-changes-row", shown)

/** A value too long for its place, for the tooltip to say whole. */
function long(text: string): string | undefined {
	return text.length > LONG ? text : undefined
}

watch(shown, () => void nextTick(measure))
// The last of a column put back: there is nothing under it to look at.
watch(columns, list => {
	if (column.value !== null && !list.some(each => each.key === column.value)) {
		column.value = null
	}
})

function onScroll(): void {
	const { value: element } = list

	if (
		element &&
		drawn.value < kept.value.length &&
		element.scrollHeight - element.scrollTop - element.clientHeight < 200
	) {
		growing.value = true
		drawn.value += PAGE
		void nextTick(() => (growing.value = false))
	}
}

function restore(line: Line): void {
	props.sheet.changes.restore([line])
}

function restoreKept(): void {
	props.sheet.changes.restore(kept.value)
}
</script>

<template>
	<section class="tabula-changes tabula-theme" :aria-label="word('title')" :data-tabula-theme="theme">
		<header class="tabula-changes-head">
			<h2 v-text="word('title')" />
			<SearchBox
				v-if="lines.length > 0"
				v-model="asked"
				v-model:text="query"
				:placeholder="word('search')"
				:locale="locale"
			/>
			<Transition name="tabula-all" mode="out-in">
				<button
					v-if="restoreAll"
					:key="restoreAll.kind"
					type="button"
					class="tabula-changes-all"
					@click="restoreKept"
				>
					<svg viewBox="0 0 24 24" aria-hidden="true">
						<path d="M9 14 4 9l5-5" />
						<path d="M4 9h10.500a5.500 5.500 0 0 1 0 11H11" />
					</svg>
					<span v-text="restoreAll.label" />
				</button>
			</Transition>
			<div v-if="choices.length > 1" class="tabula-changes-choices">
				<ButtonSwitch
					class="tabula-changes-columns"
					:items="choices"
					:active="chosen"
					:locale="locale"
					@choose="choose"
				/>
			</div>
		</header>
		<p v-if="lines.length === 0" class="tabula-changes-none" v-text="word('none')" />
		<p
			v-else-if="kept.length === 0"
			class="tabula-changes-none"
			role="status"
			v-text="word('notFound', { text: query.trim() })"
		/>
		<div
			v-else
			class="tabula-changes-list"
			:class="{ 'has-bar': tall }"
			:style="{ '--tabula-changes-lane': `${LANE}px` }"
			role="table"
			:aria-label="word('title')"
			:aria-rowcount="kept.length + 1"
		>
			<div class="tabula-changes-row is-head" role="row">
				<span role="columnheader" v-text="word('row')" />
				<span role="columnheader" v-text="word('column')" />
				<span role="columnheader" v-text="word('before')" />
				<span role="columnheader" v-text="word('after')" />
				<span role="columnheader" class="tabula-changes-act" :aria-label="word('restore')" />
			</div>
			<div class="tabula-changes-body" role="rowgroup">
				<div ref="list" class="tabula-changes-rows tabula-scroll" @scroll.passive="onScroll">
					<TransitionGroup
						name="tabula-line"
						tag="div"
						class="tabula-changes-lines"
						appear
						:css="!growing"
						@before-leave="beforeLeave"
						@after-leave="measure"
					>
						<div
							v-for="(line, index) in shown"
							:key="keyOf(line)"
							class="tabula-changes-row"
							role="row"
							:style="{ '--tabula-line-at': Math.min(index, STEPS) }"
						>
							<span role="rowheader" class="tabula-changes-name">
								<button
									type="button"
									class="tabula-changes-go"
									@click="emit('select', line.rowId, line.field)"
								>
									<FoundText :text="line.name" :query="asked" :fold="folded" />
								</button>
								<span v-if="line.detail" class="tabula-changes-detail" :title="long(line.detail)">
									<FoundText :text="line.detail" :query="asked" :fold="folded" />
								</span>
							</span>
							<span role="cell" class="is-column" :class="{ 'is-added': line.added }">
								<FoundText :text="line.column" :query="asked" :fold="folded" />
							</span>
							<span role="cell" class="is-before" :title="long(line.before)">
								<span><FoundText :text="line.before" :query="asked" :fold="folded" /></span>
							</span>
							<span role="cell" class="is-after" :title="long(line.after)">
								<span><FoundText :text="line.after" :query="asked" :fold="folded" /></span>
							</span>
							<span role="cell" class="tabula-changes-act">
								<button
									v-if="!line.added"
									type="button"
									class="tabula-changes-restore"
									:aria-label="`${word('restore')}: ${line.name}, ${line.column}`"
									@click="restore(line)"
								>
									<svg viewBox="0 0 24 24" aria-hidden="true">
										<path d="M9 14 4 9l5-5" />
										<path d="M4 9h10.500a5.500 5.500 0 0 1 0 11H11" />
									</svg>
									<span v-text="word('restore')" />
								</button>
							</span>
						</div>
					</TransitionGroup>
					<p
						v-if="kept.length > shown.length"
						class="tabula-changes-more"
						v-text="word('more', { n: count(kept.length - shown.length) })"
					/>
				</div>
				<ScrollThumbs :target="list" :lane="LANE" />
			</div>
		</div>
	</section>
</template>

<style src="./theme.css"></style>

<style>
.tabula-changes {
	display: flex;
	flex-direction: column;
	gap: 12px;
	min-width: 0;
	min-height: 0;
	background: var(--tabula-bg);
	color: var(--tabula-fg);
	font-size: calc(var(--tabula-font-size) + 1px);
}

.tabula-changes-head {
	display: flex;
	flex: none;
	flex-wrap: wrap;
	align-items: center;
	gap: 8px 14px;
	min-width: 0;
}

.tabula-changes-head h2 {
	margin: 0;
	font-size: 1.1em;
	font-weight: 600;
}

.tabula-changes button {
	font: inherit;
	cursor: pointer;
}

/* A line of its own, so that nothing under it moves as the button over the list comes and goes. */
.tabula-changes-choices {
	display: flex;
	flex: 1 1 100%;
	min-width: 0;
}

.tabula-changes-list {
	display: flex;
	flex: 1;
	flex-direction: column;
	min-height: 0;
	overflow: hidden;
	border: 1px solid var(--tabula-head-line);
	border-radius: calc(var(--tabula-radius) + 2px);
}

.tabula-changes-body {
	position: relative;
	display: flex;
	flex: 1;
	min-height: 0;
}

.tabula-changes-rows {
	flex: 1;
	min-width: 0;
	overflow: auto;
	overscroll-behavior: contain;
}

/* The bar's strip beside the rows, and as much beside the header, so the columns stay in line. */
.tabula-changes-list.has-bar .tabula-changes-rows {
	margin-right: var(--tabula-changes-lane);
}

.tabula-changes-list.has-bar .is-head {
	padding-right: calc(12px + var(--tabula-changes-lane));
}

/* Clipped: a line on its way up from under the last one would make the list look longer than it is. */
.tabula-changes-lines {
	position: relative;
	overflow: clip;
}

.tabula-changes-row {
	display: grid;
	grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1fr) 150px;
	gap: 0 16px;
	align-items: center;
	box-sizing: border-box;
	min-height: 45px;
	padding: 7px 12px;
	border-bottom: 1px solid var(--tabula-line);
	text-align: left;
	overflow-wrap: anywhere;
	transition: background-color 0.1s ease;
}

.tabula-changes-row.is-head {
	flex: none;
	min-height: 35px;
	border-bottom-color: var(--tabula-head-line);
	background: var(--tabula-head-bg);
	color: var(--tabula-muted);
	font-size: 0.93em;
	font-weight: 600;
}

.tabula-changes-rows .tabula-changes-row:hover {
	background: var(--tabula-hover-bg);
}

.tabula-changes-name {
	display: flex;
	flex-direction: column;
	align-items: flex-start;
	min-width: 0;
}

.tabula-changes-detail {
	max-width: 100%;
	overflow: hidden;
	color: var(--tabula-muted);
	font-size: 0.9em;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.tabula-changes .is-before {
	color: var(--tabula-muted);
}

/* A long note would push the other lines out of sight. */
.tabula-changes :is(.is-before, .is-after) > span {
	display: -webkit-box;
	overflow: hidden;
	-webkit-box-orient: vertical;
	-webkit-line-clamp: 3;
}

.tabula-changes .is-after {
	font-weight: 600;
}

.tabula-changes .is-added {
	color: var(--tabula-info-text);
}

.tabula-changes-go {
	padding: 0;
	border: 0;
	background: transparent;
	color: inherit;
	font-weight: 600;
	text-align: left;
}

.tabula-changes-go:hover {
	color: var(--tabula-accent-text);
	text-decoration: underline;
}

.tabula-changes .tabula-changes-act {
	justify-self: end;
	white-space: nowrap;
}

.tabula-changes-restore {
	display: inline-flex;
	align-items: center;
	gap: 6px;
	height: 28px;
	padding: 0 9px;
	border: 0;
	border-radius: var(--tabula-radius);
	background: transparent;
	color: var(--tabula-accent-text);
	white-space: nowrap;
	transition: background-color 0.12s ease;
}

.tabula-changes-restore:hover {
	background: var(--tabula-range-bg);
}

.tabula-changes-all {
	display: inline-flex;
	align-items: center;
	gap: 7px;
	height: 32px;
	margin-left: auto;
	padding: 0 14px;
	border: 1px solid var(--tabula-accent);
	border-radius: var(--tabula-radius);
	background: var(--tabula-range-bg);
	color: var(--tabula-accent-text);
	font-weight: 600;
	transition: box-shadow 0.15s ease;
}

.tabula-changes .tabula-changes-all {
	font-weight: 600;
	white-space: nowrap;
}

.tabula-changes-all span {
	overflow: hidden;
	text-overflow: ellipsis;
}

.tabula-changes-all:hover {
	box-shadow: inset 0 0 0 1px var(--tabula-accent);
}

.tabula-changes-all svg,
.tabula-changes-restore svg {
	flex: none;
	width: 14px;
	height: 14px;
	fill: none;
	stroke: currentColor;
	stroke-linecap: round;
	stroke-linejoin: round;
	stroke-width: 2;
}

.tabula-changes button:focus-visible {
	outline: 2px solid var(--tabula-accent);
	outline-offset: -1px;
}

.tabula-changes-more,
.tabula-changes-none {
	margin: 0;
	padding: 12px;
	color: var(--tabula-muted);
	text-align: center;
}

/* Lines that come rise into place one after another; those that go fade where they were. */
:is(.tabula-changes, .tabula-clashes) .tabula-line-enter-active {
	transition:
		opacity 0.26s ease calc(var(--tabula-line-at) * 25ms),
		transform 0.26s ease calc(var(--tabula-line-at) * 25ms);
}

:is(.tabula-changes, .tabula-clashes) .tabula-line-enter-from {
	opacity: 0;
	transform: translateY(10px);
}

:is(.tabula-changes, .tabula-clashes) .tabula-line-move {
	transition: transform 0.26s cubic-bezier(0.3, 0.7, 0.3, 1);
}

:is(.tabula-changes, .tabula-clashes) .tabula-line-leave-active {
	position: absolute;
	right: 0;
	left: 0;
	transition: opacity 0.14s ease;
	pointer-events: none;
}

:is(.tabula-changes, .tabula-clashes) .tabula-line-leave-to {
	opacity: 0;
}

.tabula-changes .tabula-all-enter-active,
.tabula-changes .tabula-all-leave-active {
	overflow: hidden;
	transition:
		height 0.2s ease,
		margin 0.2s ease,
		opacity 0.18s ease,
		transform 0.18s ease;
}

.tabula-changes .tabula-all-enter-from,
.tabula-changes .tabula-all-leave-to {
	opacity: 0;
	transform: translateX(14px);
}

/* Where the button has a line of its own, the line opens and closes rather than pushing the list down. */
@media (max-width: 760px) {
	.tabula-changes .tabula-all-enter-from,
	.tabula-changes .tabula-all-leave-to {
		height: 0;
		margin-top: -8px;
		transform: none;
	}
}

.tabula-changes-none {
	animation: tabula-none-in 0.26s ease;
}

@keyframes tabula-none-in {
	from {
		opacity: 0;
		transform: translateY(6px);
	}
}

/*
 * Narrow: four columns would cut a code and a price in two, so a change takes three lines: the row, the
 * column, its old and new value. The header is left for a screen reader, and the button keeps its
 * picture alone.
 */
@media (max-width: 640px) {
	.tabula-changes-row {
		grid-template: "name name act" auto "column column act" auto "before after act" auto / auto minmax(0, 1fr) 44px;
		gap: 2px 8px;
		padding: 8px 4px 8px 10px;
	}

	.tabula-changes-row.is-head {
		position: absolute;
		width: 1px;
		height: 1px;
		min-height: 0;
		padding: 0;
		overflow: hidden;
		clip-path: inset(50%);
	}

	.tabula-changes-name {
		flex-direction: row;
		grid-area: name;
		align-items: center;
		gap: 8px;
	}

	.tabula-changes .is-column {
		grid-area: column;
		color: var(--tabula-muted);
	}

	.tabula-changes .is-before {
		grid-area: before;
	}

	.tabula-changes .is-before > span:not(:empty)::after {
		content: " →";
	}

	.tabula-changes .is-after {
		grid-area: after;
	}

	.tabula-changes .tabula-changes-act {
		grid-area: act;
	}

	.tabula-changes-all {
		width: 100%;
	}

	.tabula-changes-all {
		justify-content: center;
	}

	.tabula-changes-act span {
		display: none;
	}
}

@media (pointer: coarse) {
	.tabula-changes-restore,
	.tabula-changes-all {
		height: 44px;
	}

	.tabula-changes-go {
		min-height: 44px;
	}
}

@media (prefers-reduced-motion: reduce) {
	.tabula-changes,
	.tabula-changes * {
		animation: none !important;
		transition: none !important;
	}
}
</style>
