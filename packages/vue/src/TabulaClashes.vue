<script lang="ts">
import type { CellClash, CellWrite } from "@nouxwell/tabula-core"

/** What the user had put in a cell they gave up, with what its record filled: for taking it back. */
const held = new WeakMap<CellClash, readonly CellWrite[]>()
</script>

<script setup lang="ts">
import { formatCell, type CellValue, type RowId } from "@nouxwell/tabula-core"
import { computed, nextTick, onBeforeUnmount, ref, useId, watch, type PropType } from "vue"
import ButtonSwitch, { type SwitchItem } from "./ButtonSwitch.vue"
import FoundText from "./FoundText.vue"
import { useLeaving } from "./leaving.js"
import { CLASHES_TEXT, type GridLocale } from "./messages.js"
import ScrollThumbs from "./ScrollThumbs.vue"
import SearchBox from "./SearchBox.vue"
import type { GridSheet } from "./sheet.js"
import TabulaChanges from "./TabulaChanges.vue"
import type { GridTheme } from "./types.js"

/**
 * Which value stays, when someone else changed the cells the user did: what the system holds and what
 * the user put stand side by side, the one that stays marked, and a press on the other takes it. The
 * user's stands marked to begin with. A row's cells are together under its name; either side is taken
 * for all of them at once, and the exceptions pressed after it.
 *
 * It is as tall as what it holds, up to the room it is given, and the list in it scrolls. What to do
 * next, such as saving, is the application's: the `actions` slot. The other changes are under a line
 * at the end, for the user to look over.
 */
const props = defineProps({
	/** The sheet, from `createGridSheet`. */
	sheet: { type: Object as PropType<GridSheet>, required: true },
	/** The cells both changed, as `sheet.refresh(rows, { settle: true })` answers. */
	clashes: { type: Array as PropType<readonly CellClash[]>, required: true },
	/** The field that names a row, such as a person's name. The schema's first by default. */
	nameField: { type: String, default: undefined },
	/** A field that says more of a row, such as its code, written beside its name and searched too. */
	detailField: { type: String, default: undefined },
	/** Draws a close button, which emits `close`. */
	closable: { type: Boolean, default: false },
	locale: { type: String as PropType<GridLocale>, default: "tr" },
	theme: { type: String as PropType<GridTheme>, default: "light" }
})

const emit = defineEmits<{ close: [] }>()

defineSlots<{
	/** What happened, over the list: "3 kişi siz bakarken değişti". */
	notice?: (about: { readonly rows: number; readonly cells: number }) => unknown
	/** A row's name, such as with its picture. */
	row?: (row: { readonly rowId: RowId; readonly label: string; readonly detail: string }) => unknown
	/** The buttons under the list. */
	actions?: (sums: { readonly mine: number; readonly theirs: number }) => unknown
}>()

/** How many rows are drawn at a time; the next ones come as the list is scrolled. */
const PAGE = 40
/** With more cells than this there is a box to search them, and buttons for either side's. */
const MANY = 8
/** Rows coming in follow each other by a moment, up to this many. */
const STEPS = 10
/** A value longer than this is cut, and whole in its tooltip. */
const LONG = 24

interface Cell {
	readonly key: string
	readonly clash: CellClash
	readonly column: string
	readonly before: string
	readonly theirs: string
	readonly mine: string
	/** The system's value stays. */
	readonly taken: boolean
}

interface Row {
	readonly rowId: RowId
	readonly name: string
	readonly detail: string
	readonly cells: readonly Cell[]
}

const id = useId()
const words = computed(() => CLASHES_TEXT[props.locale])
const version = ref(0)
const asked = ref("")
const typed = ref("")
const side = ref<"all" | "mine" | "theirs">("all")
const others = ref(false)
/** The list of the others is made as it is first opened. */
const othersMade = ref(false)
const drawn = ref(PAGE)
const growing = ref(false)
const list = ref<HTMLElement | null>(null)

onBeforeUnmount(props.sheet.changes.subscribe(() => version.value++))

function word(name: string, values: Readonly<Record<string, string>> = {}): string {
	return Object.entries(values).reduce(
		(text, [key, value]) => text.replace(`{${key}}`, value),
		words.value[name] ?? name
	)
}

function count(value: number): string {
	return value.toLocaleString(props.locale === "tr" ? "tr-TR" : "en-US")
}

function folded(text: string): string {
	return text.toLocaleLowerCase(props.locale)
}

function written(key: string, value: CellValue): string {
	return formatCell(props.sheet.schema.field(key), value, props.sheet.settings) || word("empty")
}

/** What the user's side holds: the cell itself, or what it held before they gave it up. */
function mineOf(clash: CellClash, taken: boolean): CellValue {
	return taken
		? (held.get(clash)?.find(cell => cell.field === clash.field)?.value ?? clash.mine)
		: props.sheet.store.get(clash.rowId, clash.field)
}

const rows = computed<Row[]>(() => {
	void version.value

	const { changes, schema, store } = props.sheet
	const name = props.nameField ?? schema.fields[0]?.key ?? ""
	const cells = new Map<RowId, Cell[]>()

	for (const clash of props.clashes) {
		const { rowId, field } = clash

		if (!store.has(rowId)) {
			continue
		}

		const taken = !changes.isChanged(rowId, field)

		cells.set(rowId, [
			...(cells.get(rowId) ?? []),
			{
				key: `${rowId}|${field}`,
				clash,
				column: schema.field(field).label,
				before: written(field, clash.before),
				theirs: written(field, clash.theirs),
				mine: written(field, mineOf(clash, taken)),
				taken
			}
		])
	}

	return [...cells].map(([rowId, own]) => ({
		rowId,
		name: written(name, store.get(rowId, name)),
		detail:
			props.detailField && schema.has(props.detailField)
				? formatCell(schema.field(props.detailField), store.get(rowId, props.detailField), props.sheet.settings)
				: "",
		cells: own
	}))
})
const every = computed(() => rows.value.flatMap(row => row.cells))
const sums = computed(() => {
	const theirs = every.value.filter(cell => cell.taken).length

	return { mine: every.value.length - theirs, theirs }
})
const sumText = computed(() => {
	const { mine, theirs } = sums.value

	return theirs === 0
		? word("allMine")
		: mine === 0
			? word("allTheirs")
			: word("sum", { mine: count(mine), theirs: count(theirs) })
})
const sides = computed<SwitchItem[]>(() => [
	{ key: "all", name: word("all"), count: count(every.value.length) },
	{ key: "mine", name: word("mine"), count: count(sums.value.mine) },
	{ key: "theirs", name: word("theirs"), count: count(sums.value.theirs) }
])
/** The rows with the cells the search and the side leave; a row found by its name keeps them all. */
const kept = computed<Row[]>(() =>
	rows.value.flatMap(row => {
		const named = [row.name, row.detail].some(text => folded(text).includes(asked.value))
		const cells = row.cells.filter(
			cell =>
				(side.value === "all" || cell.taken === (side.value === "theirs")) &&
				(named ||
					[cell.column, cell.before, cell.theirs, cell.mine].some(text => folded(text).includes(asked.value)))
		)

		return cells.length === 0 ? [] : [{ ...row, cells }]
	})
)
const shown = computed(() => kept.value.slice(0, drawn.value))
const keptCells = computed(() => kept.value.flatMap(row => row.cells))
/** The changes nobody else made, under the line at the end. */
const otherCount = computed(() => {
	void version.value

	const asks = new Set(every.value.map(cell => cell.key))

	return props.sheet.changes.cells().filter(cell => !asks.has(`${cell.rowId}|${cell.field}`)).length
})
const { beforeLeave } = useLeaving(list, ".tabula-clashes-row", shown)

watch([asked, side], () => {
	drawn.value = PAGE

	if (list.value) {
		list.value.scrollTop = 0
	}
})
// The last of a side went to the other: there is nothing left to look at.
watch(sums, ({ mine, theirs }) => {
	if ((side.value === "mine" && mine === 0) || (side.value === "theirs" && theirs === 0)) {
		side.value = "all"
	}
})

function onScroll(): void {
	const { value: element } = list

	if (
		element &&
		drawn.value < kept.value.length &&
		element.scrollHeight - element.scrollTop - element.clientHeight < 300
	) {
		growing.value = true
		drawn.value += PAGE
		void nextTick(() => (growing.value = false))
	}
}

/** Puts the system's values in, remembering the user's. */
function takeTheirs(cells: readonly Cell[]): void {
	const { changes, schema, store } = props.sheet
	const asks = cells.filter(cell => !cell.taken).map(cell => cell.clash)

	for (const clash of asks) {
		const field = schema.field(clash.field)
		const keys = field.type === "lookup" ? [field.key, ...field.fills] : [field.key]

		held.set(
			clash,
			keys.map(key => ({ rowId: clash.rowId, field: key, value: store.get(clash.rowId, key) }))
		)
	}

	changes.restore(asks)
}

function keepMine(cells: readonly Cell[]): void {
	props.sheet.store.setCells(
		cells
			.filter(cell => cell.taken)
			.flatMap(({ clash }) => held.get(clash) ?? [{ rowId: clash.rowId, field: clash.field, value: clash.mine }])
	)
}

async function toggleOthers(): Promise<void> {
	if (!othersMade.value) {
		othersMade.value = true
		await nextTick()
	}

	others.value = !others.value
}

function long(text: string): string | undefined {
	return text.length > LONG ? text : undefined
}
</script>

<template>
	<section class="tabula-clashes tabula-theme" :aria-labelledby="`${id}-title`" :data-tabula-theme="theme">
		<header class="tabula-clashes-head">
			<h2 :id="`${id}-title`" v-text="word('title')" />
			<SearchBox
				v-if="every.length > MANY"
				v-model="asked"
				v-model:text="typed"
				:placeholder="word('search')"
				:locale="locale"
			/>
			<button
				v-if="closable"
				type="button"
				class="tabula-clashes-close"
				:aria-label="word('close')"
				:title="word('close')"
				@click="emit('close')"
			>
				<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
			</button>
		</header>
		<div class="tabula-clashes-notice" role="status">
			<span class="tabula-clashes-sign">
				<svg viewBox="0 0 24 24" aria-hidden="true">
					<circle cx="9" cy="8" r="3" />
					<path d="M3 19c0-3.300 2.700-5.500 6-5.500s6 2.200 6 5.500" />
					<path d="M16 5.500a3 3 0 0 1 0 5.500M18 14.200c1.900.800 3 2.500 3 4.800" />
				</svg>
			</span>
			<div>
				<slot name="notice" :rows="rows.length" :cells="every.length">
					<strong v-text="word('notice', { n: count(rows.length) })" />
					<span v-text="word('noticeMore')" />
				</slot>
			</div>
		</div>
		<div class="tabula-clashes-bar">
			<ButtonSwitch
				v-if="every.length > MANY"
				class="tabula-clashes-sides"
				:items="sides"
				:active="side"
				:locale="locale"
				@choose="key => (side = key as typeof side)"
			/>
			<div class="tabula-clashes-cols">
				<span class="tabula-clashes-count" v-text="word('cells', { n: count(keptCells.length) })" />
				<span v-for="which in ['theirs', 'mine'] as const" :key="which" class="tabula-clashes-col">
					<span v-text="word(which)" />
					<button
						v-if="keptCells.some(cell => cell.taken !== (which === 'theirs'))"
						type="button"
						:aria-label="`${word(which)}: ${word(asked ? 'takeFound' : 'takeAll')}`"
						@click="which === 'theirs' ? takeTheirs(keptCells) : keepMine(keptCells)"
						v-text="word(asked ? 'takeFound' : 'takeAll')"
					/>
					<em v-else-if="keptCells.length > 0" v-text="word('allTaken')" />
				</span>
			</div>
		</div>
		<p
			v-if="kept.length === 0"
			class="tabula-clashes-none"
			role="status"
			v-text="word('notFound', { text: typed.trim() })"
		/>
		<div v-else class="tabula-clashes-body">
			<div ref="list" class="tabula-clashes-list tabula-scroll" @scroll.passive="onScroll">
				<TransitionGroup
					name="tabula-line"
					tag="div"
					class="tabula-clashes-rows"
					appear
					:css="!growing"
					@before-leave="beforeLeave"
				>
					<div
						v-for="(row, index) in shown"
						:key="row.rowId"
						class="tabula-clashes-row"
						role="group"
						:aria-label="row.name"
						:style="{ '--tabula-line-at': Math.min(index, STEPS) }"
					>
						<div class="tabula-clashes-name">
							<slot name="row" :row-id="row.rowId" :label="row.name" :detail="row.detail">
								<strong><FoundText :text="row.name" :query="asked" :fold="folded" /></strong>
								<span v-if="row.detail">
									<FoundText :text="row.detail" :query="asked" :fold="folded" />
								</span>
							</slot>
						</div>
						<div
							v-for="cell in row.cells"
							:key="cell.key"
							class="tabula-clashes-cell"
							role="radiogroup"
							:aria-label="`${row.name}, ${cell.column}`"
						>
							<span class="tabula-clashes-what">
								<span><FoundText :text="cell.column" :query="asked" :fold="folded" /></span>
								<small :title="long(cell.before)" v-text="word('before', { value: cell.before })" />
							</span>
							<label class="tabula-pick" :class="{ 'is-on': cell.taken }" :title="long(cell.theirs)">
								<input
									type="radio"
									:name="`${id}-${cell.key}`"
									:aria-label="`${word('theirs')}: ${cell.theirs}`"
									:checked="cell.taken"
									@change="takeTheirs([cell])"
								/>
								<span><FoundText :text="cell.theirs" :query="asked" :fold="folded" /></span>
							</label>
							<label class="tabula-pick" :class="{ 'is-on': !cell.taken }" :title="long(cell.mine)">
								<input
									type="radio"
									:name="`${id}-${cell.key}`"
									:aria-label="`${word('mine')}: ${cell.mine}`"
									:checked="!cell.taken"
									@change="keepMine([cell])"
								/>
								<span><FoundText :text="cell.mine" :query="asked" :fold="folded" /></span>
							</label>
						</div>
					</div>
				</TransitionGroup>
				<p
					v-if="kept.length > shown.length"
					class="tabula-clashes-none"
					v-text="word('more', { n: count(kept.length - shown.length) })"
				/>
			</div>
			<!-- Over the rows' margin, which holds nothing. -->
			<ScrollThumbs :target="list" />
		</div>
		<template v-if="otherCount > 0">
			<button
				type="button"
				class="tabula-clashes-others"
				:class="{ 'is-open': others }"
				:aria-expanded="others"
				:aria-controls="`${id}-others`"
				@click="toggleOthers"
			>
				<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>
				<span v-text="word('others', { n: count(otherCount) })" />
			</button>
			<div :id="`${id}-others`" class="tabula-clashes-fold" :class="{ 'is-open': others }">
				<div :inert="!others">
					<TabulaChanges
						v-if="othersMade"
						:sheet="sheet"
						:name-field="nameField"
						:detail-field="detailField"
						:leave-out="clashes"
						:locale="locale"
						:theme="theme"
					/>
				</div>
			</div>
		</template>
		<footer class="tabula-clashes-foot">
			<span aria-live="polite" v-text="sumText" />
			<slot name="actions" v-bind="sums" />
		</footer>
	</section>
</template>

<style src="./theme.css"></style>

<style>
.tabula-clashes {
	display: flex;
	flex-direction: column;
	min-width: 0;
	min-height: 0;
	background: var(--tabula-bg);
	color: var(--tabula-fg);
	font-size: calc(var(--tabula-font-size) + 1px);
}

.tabula-clashes button {
	font: inherit;
	cursor: pointer;
}

.tabula-clashes-head {
	display: flex;
	flex: none;
	flex-wrap: wrap;
	align-items: center;
	gap: 10px 14px;
	padding: 14px 24px;
}

.tabula-clashes-head h2 {
	margin: 0;
	font-size: 1.2em;
	font-weight: 600;
}

.tabula-clashes-close {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	width: 32px;
	height: 32px;
	margin-left: auto;
	padding: 0;
	border: 0;
	border-radius: var(--tabula-radius);
	background: transparent;
	color: var(--tabula-muted);
	transition: background-color 0.15s ease;
}

.tabula-clashes-close:hover {
	background: var(--tabula-hover-bg);
	color: var(--tabula-fg);
}

.tabula-clashes svg {
	flex: none;
	width: 16px;
	height: 16px;
	fill: none;
	stroke: currentColor;
	stroke-linecap: round;
	stroke-linejoin: round;
	stroke-width: 2;
}

/* Nothing is wrong and nothing is lost: it asks, in the colour of a warning and not of an error. */
.tabula-clashes-notice {
	display: flex;
	flex: none;
	align-items: center;
	gap: 14px;
	padding: 13px 24px;
	background: var(--tabula-warning-bg);
	line-height: 1.4;
}

.tabula-clashes-notice > div {
	display: flex;
	flex-direction: column;
	min-width: 0;
}

.tabula-clashes-notice strong {
	font-size: 1.05em;
	font-weight: 600;
}

.tabula-clashes-sign {
	display: inline-flex;
	flex: none;
	align-items: center;
	justify-content: center;
	width: 36px;
	height: 36px;
	border-radius: 50%;
	background: color-mix(in srgb, var(--tabula-warning) 32%, var(--tabula-bg));
	color: var(--tabula-warning-mark);
}

.tabula-clashes-bar {
	display: flex;
	flex: none;
	flex-direction: column;
	gap: 12px;
	padding: 12px 24px;
	border-bottom: 1px solid var(--tabula-line);
	background: var(--tabula-head-bg);
}

.tabula-clashes-sides {
	flex: none;
}

.tabula-clashes-cols,
.tabula-clashes-cell {
	display: grid;
	grid-template-columns: minmax(0, 1fr) minmax(0, 230px) minmax(0, 230px);
	gap: 0 14px;
	align-items: center;
}

.tabula-clashes-cols {
	color: var(--tabula-muted);
	font-size: 0.93em;
	font-weight: 600;
}

.tabula-clashes-col {
	display: flex;
	align-items: center;
	gap: 10px;
	min-width: 0;
}

.tabula-clashes-col button {
	padding: 2px 0;
	border: 0;
	background: transparent;
	color: var(--tabula-accent-text);
	font-weight: 600;
	white-space: nowrap;
}

.tabula-clashes-col button:hover {
	text-decoration: underline;
}

.tabula-clashes-col em {
	font-style: normal;
	font-weight: 400;
	white-space: nowrap;
}

/* As tall as its rows, and shorter when there is no room for them all. */
.tabula-clashes-body {
	position: relative;
	display: flex;
	flex: 0 1 auto;
	min-height: 0;
}

.tabula-clashes-list {
	flex: 1;
	min-width: 0;
	overflow: auto;
	overscroll-behavior: contain;
}

/* Clipped, as the lines of `TabulaChanges` are. */
.tabula-clashes-rows {
	position: relative;
	overflow: clip;
}

.tabula-clashes-row {
	display: flex;
	flex-direction: column;
	gap: 9px;
	box-sizing: border-box;
	padding: 12px 24px 14px;
	border-bottom: 1px solid var(--tabula-line);
	background: var(--tabula-bg);
}

.tabula-clashes-row:last-child {
	border-bottom: 0;
}

.tabula-clashes-name {
	display: flex;
	align-items: center;
	gap: 10px;
	min-width: 0;
	overflow-wrap: anywhere;
}

.tabula-clashes-name strong {
	font-weight: 600;
}

.tabula-clashes-name > span {
	color: var(--tabula-muted);
	font-size: 0.93em;
}

.tabula-clashes-what {
	display: flex;
	flex-direction: column;
	min-width: 0;
	line-height: 1.35;
}

.tabula-clashes-what small {
	overflow: hidden;
	color: var(--tabula-muted);
	font-size: 0.93em;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.tabula-pick {
	display: flex;
	align-items: center;
	gap: 9px;
	box-sizing: border-box;
	min-width: 0;
	min-height: 38px;
	padding: 6px 12px;
	border: 1px solid var(--tabula-head-line);
	border-radius: calc(var(--tabula-radius) + 2px);
	color: var(--tabula-muted);
	font-variant-numeric: tabular-nums;
	cursor: pointer;
	transition:
		border-color 0.18s ease,
		background-color 0.18s ease,
		color 0.18s ease;
}

.tabula-pick:hover {
	border-color: var(--tabula-accent);
}

.tabula-pick.is-on {
	border-color: var(--tabula-accent);
	background: var(--tabula-range-bg);
	color: var(--tabula-fg);
	font-weight: 600;
}

.tabula-pick input {
	flex: none;
	width: 16px;
	height: 16px;
	margin: 0;
	accent-color: var(--tabula-accent);
	cursor: pointer;
}

.tabula-pick:focus-within {
	outline: 2px solid var(--tabula-accent);
	outline-offset: 1px;
}

.tabula-pick:not(:has(:focus-visible)) {
	outline: none;
}

/* A long note would push the other rows out of sight. */
.tabula-pick > span {
	display: -webkit-box;
	overflow: hidden;
	overflow-wrap: anywhere;
	-webkit-box-orient: vertical;
	-webkit-line-clamp: 2;
}

.tabula-clashes-none {
	margin: 0;
	padding: 16px 24px;
	color: var(--tabula-muted);
	text-align: center;
}

.tabula-clashes-others {
	display: flex;
	flex: none;
	align-items: center;
	gap: 8px;
	padding: 12px 24px;
	border: 0;
	border-top: 1px solid var(--tabula-line);
	background: transparent;
	color: var(--tabula-muted);
	text-align: left;
	transition: color 0.15s ease;
}

.tabula-clashes-others:hover {
	color: var(--tabula-fg);
}

.tabula-clashes-others svg {
	transition: transform 0.2s ease;
}

.tabula-clashes-others.is-open svg {
	transform: rotate(90deg);
}

.tabula-clashes-fold {
	display: grid;
	flex: 0 1 auto;
	grid-template-rows: 0fr;
	min-height: 0;
	transition: grid-template-rows 0.22s ease;
}

.tabula-clashes-fold.is-open {
	grid-template-rows: 1fr;
}

.tabula-clashes-fold > div {
	display: flex;
	min-height: 0;
	max-height: 300px;
	padding: 0 24px;
	overflow: hidden;
}

.tabula-clashes-fold .tabula-changes {
	flex: 1;
	padding-bottom: 14px;
}

/* The line over it has said what it is. */
.tabula-clashes-fold .tabula-changes-head h2 {
	display: none;
}

.tabula-clashes-foot {
	display: flex;
	flex: none;
	flex-wrap: wrap;
	align-items: center;
	justify-content: flex-end;
	gap: 10px;
	padding: 14px 24px;
	border-top: 1px solid var(--tabula-head-line);
}

.tabula-clashes-foot > span:first-child {
	flex: 1 1 200px;
	color: var(--tabula-muted);
}

.tabula-clashes button:focus-visible {
	outline: 2px solid var(--tabula-accent);
	outline-offset: 1px;
}

/* Narrow: the two values take the line, and what they are of stands over them. */
@media (max-width: 640px) {
	.tabula-clashes-head,
	.tabula-clashes-notice,
	.tabula-clashes-bar,
	.tabula-clashes-row,
	.tabula-clashes-foot {
		padding-right: 16px;
		padding-left: 16px;
	}

	.tabula-clashes-head .tabula-search {
		order: 1;
	}

	.tabula-clashes-notice {
		align-items: flex-start;
	}

	.tabula-clashes-cols,
	.tabula-clashes-cell {
		grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
		gap: 6px 8px;
	}

	.tabula-clashes-count {
		display: none;
	}

	.tabula-clashes-what {
		flex-direction: row;
		grid-column: 1 / -1;
		align-items: baseline;
		justify-content: space-between;
		gap: 12px;
	}

	.tabula-clashes-foot > span:first-child {
		flex-basis: 100%;
	}
}

@media (pointer: coarse) {
	.tabula-pick {
		min-height: 44px;
	}

	.tabula-clashes-close {
		width: 44px;
		height: 44px;
	}

	.tabula-clashes-col button,
	.tabula-clashes-others {
		min-height: 44px;
	}
}

@media (prefers-reduced-motion: reduce) {
	.tabula-clashes,
	.tabula-clashes * {
		animation: none !important;
		transition: none !important;
	}
}
</style>
