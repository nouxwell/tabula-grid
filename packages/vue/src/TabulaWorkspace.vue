<script setup lang="ts">
import {
	formatCell,
	GROW_ORIGIN,
	isBlankRow,
	LOAD_ORIGIN,
	planColumnFill,
	type ColumnFilters,
	type ColumnLayout,
	type ColumnSort,
	type FoundCell,
	type Issue,
	type MarkedCell,
	type StoreChange
} from "@nouxwell/tabula-core"
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch, type PropType } from "vue"
import ArrivingLine from "./ArrivingRows.vue"
import { GRID_TEXT, WORKSPACE_TEXT, type GridLocale } from "./messages.js"
import type { GridSheet } from "./sheet.js"
import TabulaColumnFill from "./TabulaColumnFill.vue"
import TabulaFilters from "./TabulaFilters.vue"
import TabulaFind from "./TabulaFind.vue"
import TabulaFormulaBar from "./TabulaFormulaBar.vue"
import TabulaGrid from "./TabulaGrid.vue"
import TabulaIssues from "./TabulaIssues.vue"
import TabulaSheetTabs from "./TabulaSheetTabs.vue"
import TabulaStatusBar from "./TabulaStatusBar.vue"
import TabulaToolbar from "./TabulaToolbar.vue"
import type { ArrivingRows, ColumnSource, FindWorkbook, GridMenuItem, GridTheme, SheetTab, ToolName } from "./types.js"

/**
 * A whole sheet in one component: the tools, the formula bar, find and replace, the grid, its issues
 * beside it, or under it on a phone, the filters in use, filling a column, the tabs when there are
 * several sheets, and the status bar. It draws the sheet `createGridSheet` made and fills the box it is put in.
 *
 * With several sheets the application keeps them: it gives the open one as `sheet`, null while it
 * loads, and the others' names as `tabs`. The slots put its own parts in: `notices` above the tools,
 * `tools` at the end of them, `loading` while there is no sheet, `status` at the end of the bar
 * below.
 */
const props = defineProps({
	/** The sheet drawn. Null while it loads. */
	sheet: { type: Object as PropType<GridSheet | null>, default: null },
	/** The sheets there are, one tab each; none drawn for a single sheet. */
	tabs: { type: Array as PropType<readonly SheetTab[]>, default: () => [] },
	/** Which tools there are: see `TabulaToolbar`. */
	tools: { type: Array as PropType<readonly ToolName[]>, default: undefined },
	/** The application's own items in the grid's right-click menu. */
	menuItems: { type: Array as PropType<readonly GridMenuItem[]>, default: () => [] },
	/**
	 * Offer to write a value into the rest of its column's empty cells, when it is put in a required
	 * column that has more of them.
	 */
	offerFill: { type: Boolean, default: true },
	/**
	 * Gives a tab's sheet by its id, opening it when it is not open yet: find and replace can then look
	 * in every tab. Null for one that cannot be opened.
	 */
	sheetOf: { type: Function as PropType<(id: string) => Promise<GridSheet | null>>, default: undefined },
	/** Where the columns' values are picked from, by field key: see `TabulaGrid`. */
	sources: { type: Object as PropType<Readonly<Record<string, ColumnSource>>>, default: undefined },
	/**
	 * The rest of the sheet's rows are still coming, `done` of `total` here already, as
	 * `sheet.load()` puts them in: it says so beside the tools, and what needs every row, such as a
	 * sort, a find or filling a column, waits for them. Null once they are all here.
	 */
	arriving: { type: Object as PropType<ArrivingRows | null>, default: null },
	/** No rows but those there are: see `TabulaGrid`. */
	fixedRows: { type: Boolean, default: false },
	readonly: { type: Boolean, default: false },
	locale: { type: String as PropType<GridLocale>, default: "tr" },
	theme: { type: String as PropType<GridTheme>, default: "light" }
})

const emit = defineEmits<{
	/** Something to say to the user in passing, such as "12 hücre değişti". */
	notice: [text: string]
	/** One of the application's `menuItems` was chosen. */
	menu: [key: string]
	/** The rows stopped coming (`arriving.failed`) and the user asks for the rest again. */
	resume: []
	/** The `download` tool was pressed, when `tools` has it: the application writes the file. */
	download: []
}>()

/** The open sheet's tab, by its id. */
const active = defineModel<string>("active", { default: "" })
/** Whether the list of issues is open beside the sheet. On a phone it opens from its own bar. */
const issuesOpen = defineModel<boolean>("issuesOpen", { default: false })

/** Pixels under which it is drawn for a phone. */
const NARROW = 640

const root = ref<HTMLElement | null>(null)
const grid = ref<InstanceType<typeof TabulaGrid> | null>(null)
const narrow = ref(false)
const findOpen = ref(false)
const found = shallowRef<{ readonly cells: readonly FoundCell[]; readonly current: FoundCell | null } | null>(null)
const fillOpen = ref(false)
const preview = shallowRef<ReadonlyMap<string, string> | undefined>(undefined)
const zoom = ref(1)
const totals = ref(false)
let sizes: ResizeObserver | null = null

onMounted(() => {
	sizes = new ResizeObserver(() => (narrow.value = (root.value?.clientWidth ?? NARROW) < NARROW))

	if (root.value) {
		sizes.observe(root.value)
	}
})

const words = computed(() => WORKSPACE_TEXT[props.locale])

function word(name: string, values: Readonly<Record<string, string>> = {}): string {
	return Object.entries(values).reduce(
		(text, [key, value]) => text.replace(`{${key}}`, value),
		words.value[name] ?? name
	)
}

function count(value: number): string {
	return value.toLocaleString(props.locale === "tr" ? "tr-TR" : "en-US")
}

/** The sheet keeps how its columns stand; the grid's menus and the tools change it there. */
const columns = computed<ColumnLayout>({
	get: () => props.sheet?.columns.value ?? {},
	set: value => {
		const { sheet } = props

		if (sheet) {
			sheet.columns.value = value
		}
	}
})
const columnWidths = computed<Readonly<Record<string, number>>>({
	get: () => props.sheet?.columnWidths.value ?? {},
	set: value => {
		const { sheet } = props

		if (sheet) {
			sheet.columnWidths.value = value
		}
	}
})
const filters = computed<ColumnFilters>({
	get: () => props.sheet?.filters.value ?? {},
	set: value => {
		const { sheet } = props

		if (sheet) {
			sheet.filters.value = value
		}
	}
})
const sort = computed<ColumnSort | null>({
	get: () => props.sheet?.sort.value ?? null,
	set: value => {
		const { sheet } = props

		if (sheet) {
			sheet.sort.value = value
		}
	}
})

/** The panel's switch and the tools' "with issues" are one thing. */
const onlyIssueRows = computed<boolean | undefined>({
	get: () => props.sheet?.shown.value === "issues",
	set: only => {
		const { sheet } = props

		if (sheet) {
			sheet.shown.value = only ? "issues" : "all"
		}
	}
})

/** The tabs, for a find in all of them; none when there is one, or no way to the others. */
const workbook = computed<FindWorkbook | undefined>(() => {
	const { sheetOf, tabs } = props

	return sheetOf && tabs.length > 1
		? {
				active: active.value,
				sheets: tabs,
				sheet: sheetOf,
				open: id => (active.value = id)
			}
		: undefined
})

/** The key of the item that opens the column filling, among the application's own. */
const FILL_ITEM = "tabula:fillColumn"
const items = computed<readonly GridMenuItem[]>(() =>
	props.readonly
		? props.menuItems
		: [{ key: FILL_ITEM, label: word("fillColumn"), disabled: props.arriving !== null }, ...props.menuItems]
)

function onMenu(key: string): void {
	if (key === FILL_ITEM) {
		fillOpen.value = true
	} else {
		emit("menu", key)
	}
}

/** Find opens with the keys too, whatever the tools say. */
function onFind(): void {
	if (props.arriving) {
		emit("notice", GRID_TEXT[props.locale].arriving ?? "")
	} else {
		findOpen.value = true
	}
}

const issueCount = computed(() => props.sheet?.counts.errors ?? 0)

function goToIssue(issue: Issue): void {
	if (issue.rowId !== null) {
		grid.value?.goTo(issue.rowId, issue.field)
	}
}

function onReplaced(changed: number, skipped: number): void {
	if (changed > 0) {
		emit("notice", word("replaced", { n: count(changed) }))
	}

	if (skipped > 0) {
		emit("notice", word("skipped", { n: count(skipped) }))
	}
}

// ---------------------------------------------------------------- the rest of a column

/** A value just put in a required column that has more empty cells, offered for them all. */
const offer = shallowRef<{
	readonly cell: MarkedCell
	readonly field: string
	readonly value: string
	readonly count: number
} | null>(null)
let stopStore: (() => void) | null = null
/** A formula typed into one cell, offered for the rest of its column. */
const formula = shallowRef<{
	readonly rowId: string
	readonly field: string
	readonly label: string
	readonly text: string
	readonly others: number
	readonly blanks: number
} | null>(null)

/** The rows shown that hold anything, but the one the formula was typed in. */
function otherRows(sheet: GridSheet, rowId: string): string[] {
	const { view, store, schema } = sheet

	return Array.from({ length: view.size }, (_, at) => view.rowIdAt(at)).filter(
		(each): each is string =>
			each !== undefined && each !== rowId && !isBlankRow(schema, key => store.get(each, key))
	)
}

function onEntered(entry: { readonly rowId: string; readonly field: string; readonly text: string }): void {
	const { sheet } = props

	if (!sheet || !props.offerFill || props.arriving) {
		return
	}

	const rows = otherRows(sheet, entry.rowId)

	if (rows.length > 0) {
		offer.value = null
		formula.value = {
			...entry,
			label: sheet.schema.field(entry.field).label,
			others: rows.length,
			blanks: rows.filter(rowId => sheet.store.get(rowId, entry.field) === null).length
		}
	}
}

function takeFormula(onlyEmpty: boolean): void {
	const { sheet } = props
	const taken = formula.value

	formula.value = null

	if (!sheet || !taken) {
		return
	}

	const { writes } = planColumnFill({
		schema: sheet.schema,
		store: sheet.store,
		settings: sheet.settings,
		field: taken.field,
		source: {
			kind: "work",
			work: rowId => {
				const outcome = grid.value?.workOut(rowId, taken.field, taken.text)

				return outcome?.ok ? outcome.value : undefined
			}
		},
		rowIds: otherRows(sheet, taken.rowId),
		onlyEmpty,
		editable: (rowId, key) => grid.value?.canEdit(rowId, key) ?? true
	})

	if (writes.length > 0) {
		sheet.store.setCells(writes, { origin: "fill" })
	}

	emit("notice", word("replaced", { n: count(writes.length) }))
	grid.value?.focus()
}

/** A cell the user filled, in a column that must be filled: the first thing the change did. */
function filledCell(change: StoreChange): MarkedCell | null {
	const { sheet } = props
	const first = change.operations[0]

	return sheet &&
		props.offerFill &&
		!props.readonly &&
		change.origin === null &&
		first?.kind === "set" &&
		first.before === null &&
		first.after !== null &&
		sheet.schema.field(first.field).required
		? { rowId: first.rowId, field: first.field }
		: null
}

watch(
	() => props.sheet,
	sheet => {
		stopStore?.()
		stopStore = null
		offer.value = null
		formula.value = null
		found.value = null
		fillOpen.value = false
		preview.value = undefined
		stopStore =
			sheet?.store.subscribe(change => {
				// The row typing went on into, or more of the sheet's own: what was typed before still stands.
				if (change.origin === GROW_ORIGIN || change.origin === LOAD_ORIGIN) {
					return
				}

				offer.value = null
				formula.value = null

				const cell = filledCell(change)

				if (cell) {
					void nextTick(() => offerRest(sheet, cell))
				}
			}) ?? null
	},
	{ immediate: true }
)

function offerRest(sheet: GridSheet, cell: MarkedCell): void {
	const value = sheet.store.has(cell.rowId) ? sheet.store.get(cell.rowId, cell.field) : null
	// A value the column refuses is not one to spread.
	const refused = value === null || sheet.issues.issuesAt(cell.rowId, cell.field).length > 0
	const blanks = refused ? null : (grid.value?.columnBlanks(cell) ?? null)

	if (blanks && blanks.count > 0 && props.sheet === sheet && !formula.value) {
		offer.value = {
			cell,
			field: blanks.label,
			value: formatCell(sheet.schema.field(cell.field), value, sheet.settings),
			count: blanks.count
		}
	}
}

function takeOffer(): void {
	const taken = offer.value

	offer.value = null

	if (taken) {
		const filled = grid.value?.fillBlanks(taken.cell) ?? 0

		emit("notice", word("replaced", { n: count(filled) }))
		grid.value?.focus()
	}
}

function closeFill(): void {
	fillOpen.value = false
	grid.value?.focus()
}

onBeforeUnmount(() => {
	sizes?.disconnect()
	stopStore?.()
})

defineExpose({
	/** The grid, for what is not here: `goTo`, the selection, the marks. */
	grid,
	focus: () => grid.value?.focus()
})
</script>

<template>
	<div ref="root" class="tabula-workspace tabula-theme" :class="{ 'is-narrow': narrow }" :data-tabula-theme="theme">
		<slot name="notices" />
		<!-- Faded in by its own style: a transition waits for a page that is not on screen. -->
		<div v-if="sheet" class="tabula-workspace-sheet">
			<TabulaToolbar
				v-model:find-open="findOpen"
				v-model:zoom="zoom"
				v-model:totals="totals"
				:grid="grid"
				:sheet="sheet"
				:locale="locale"
				:theme="theme"
				:column-fill="!readonly"
				:partial="arriving !== null"
				v-bind="tools ? { tools } : {}"
				@notice="text => emit('notice', text)"
				@fill-column="fillOpen = true"
				@download="emit('download')"
			>
				<slot name="tools" :grid="grid" :sheet="sheet" />
				<button
					v-if="!narrow"
					type="button"
					class="tabula-tool-button tabula-workspace-issues"
					:class="{ 'is-pressed': issuesOpen, 'has-errors': issueCount > 0 }"
					:aria-pressed="issuesOpen"
					:title="word('issues')"
					@click="issuesOpen = !issuesOpen"
				>
					<svg viewBox="0 0 24 24" aria-hidden="true">
						<template v-if="issueCount > 0">
							<circle cx="12" cy="12" r="9" />
							<path d="M12 7.500v5.500M12 16.200h.01" />
						</template>
						<path v-else d="m5 12.500 4.500 4.500L19 7.500" />
					</svg>
					<span v-text="issueCount > 0 ? count(issueCount) : word('noIssues')" />
				</button>
				<ArrivingLine v-if="arriving" :rows="arriving" :locale="locale" @resume="emit('resume')" />
			</TabulaToolbar>
			<TabulaFormulaBar class="tabula-workspace-bar" :grid="grid" :locale="locale" :theme="theme" />
			<TabulaFind
				v-model:open="findOpen"
				v-model:found="found"
				class="tabula-workspace-find"
				:grid="grid"
				:store="sheet.store"
				:schema="sheet.schema"
				:view="sheet.view"
				:workbook="workbook"
				:value-settings="sheet.settings"
				:locale="locale"
				:theme="theme"
				@replaced="onReplaced"
			/>
			<TabulaFilters
				v-model:filters="filters"
				class="tabula-workspace-filters"
				:store="sheet.store"
				:schema="sheet.schema"
				:rows="grid?.rows ?? null"
				:value-settings="sheet.settings"
				:locale="locale"
				:theme="theme"
			/>
			<Transition name="tabula-workspace-offer">
				<div v-if="formula" class="tabula-workspace-offer is-formula" role="status">
					<span
						v-text="
							word('formulaAsk', {
								formula: formula.text,
								field: formula.label,
								n: count(formula.others)
							})
						"
					/>
					<button
						v-if="formula.blanks > 0"
						type="button"
						class="is-main"
						@click="takeFormula(true)"
						v-text="word('formulaBlanks', { n: count(formula.blanks) })"
					/>
					<button
						v-if="formula.blanks < formula.others"
						type="button"
						:class="{ 'is-main': formula.blanks === 0 }"
						@click="takeFormula(false)"
						v-text="word('formulaAll')"
					/>
					<button type="button" @click="formula = null" v-text="word('fillNo')" />
				</div>
				<div v-else-if="offer" class="tabula-workspace-offer" role="status">
					<span v-text="word('fillAsk', { field: offer.field, n: count(offer.count), value: offer.value })" />
					<button type="button" class="is-main" @click="takeOffer" v-text="word('fillYes')" />
					<button type="button" @click="offer = null" v-text="word('fillNo')" />
				</div>
			</Transition>
			<!-- Another sheet is another grid; the tools and a find going through the tabs stay. -->
			<div :key="active" class="tabula-workspace-body">
				<TabulaGrid
					ref="grid"
					v-model:columns="columns"
					v-model:column-widths="columnWidths"
					v-model:filters="filters"
					v-model:sort="sort"
					class="tabula-workspace-grid"
					:schema="sheet.schema"
					:store="sheet.store"
					:issues="sheet.issues"
					:history="sheet.history"
					:view="sheet.view"
					:changes="sheet.changes"
					:marks="sheet.marks"
					:lookups="sheet.lookups ?? undefined"
					:sheets="sheet.sheets ?? undefined"
					:value-settings="sheet.settings"
					:found="found ?? undefined"
					:menu-items="items"
					:sources="sources"
					:preview="preview"
					:readonly="readonly"
					:row-height="narrow ? 40 : 30"
					:zoom="zoom"
					:totals="totals"
					:locale="locale"
					:theme="theme"
					column-letters
					:new-row="!fixedRows"
					:fixed-rows="fixedRows"
					:arriving="arriving"
					fit
					@menu="onMenu"
					@find="onFind"
					@entered="onEntered"
				/>
				<Transition name="tabula-workspace-panel">
					<div v-if="fillOpen" class="tabula-workspace-panel is-fill">
						<TabulaColumnFill
							v-model:preview="preview"
							:grid="grid"
							:sheet="sheet"
							:locale="locale"
							:theme="theme"
							@notice="text => emit('notice', text)"
							@close="closeFill"
						/>
					</div>
					<div v-else-if="!narrow && issuesOpen" class="tabula-workspace-panel">
						<TabulaIssues
							:only-issue-rows="arriving ? undefined : onlyIssueRows"
							:issues="sheet.issues"
							:schema="sheet.schema"
							:store="sheet.store"
							:value-settings="sheet.settings"
							:address-of="grid?.addressOf"
							:locale="locale"
							:theme="theme"
							closable
							@update:only-issue-rows="only => (onlyIssueRows = only)"
							@select="goToIssue"
							@refresh-rows="sheet.view.refresh()"
							@close="issuesOpen = false"
						/>
					</div>
				</Transition>
			</div>
			<TabulaIssues
				v-if="narrow && issueCount > 0"
				:only-issue-rows="arriving ? undefined : onlyIssueRows"
				variant="sheet"
				:issues="sheet.issues"
				:schema="sheet.schema"
				:store="sheet.store"
				:value-settings="sheet.settings"
				:address-of="grid?.addressOf"
				:locale="locale"
				:theme="theme"
				@update:only-issue-rows="only => (onlyIssueRows = only)"
				@select="goToIssue"
				@refresh-rows="sheet.view.refresh()"
			/>
		</div>
		<div v-else class="tabula-workspace-loading" role="status">
			<slot name="loading">
				<span class="tabula-workspace-spin" aria-hidden="true" />
				<span v-text="word('loading')" />
			</slot>
		</div>
		<footer class="tabula-workspace-foot">
			<TabulaSheetTabs
				v-if="tabs.length > 0"
				v-model:active="active"
				class="tabula-workspace-tabs"
				:tabs="tabs"
				:locale="locale"
				:theme="theme"
				fixed
			/>
			<TabulaStatusBar
				v-if="sheet && !narrow"
				class="tabula-workspace-status"
				:grid="grid"
				:locale="locale"
				:theme="theme"
			/>
			<slot name="status" :sheet="sheet" />
		</footer>
	</div>
</template>

<style src="./theme.css"></style>

<style>
.tabula-workspace {
	display: flex;
	flex-direction: column;
	box-sizing: border-box;
	width: 100%;
	height: 100%;
	min-height: 0;
	overflow: hidden;
	background: var(--tabula-bg);
	color: var(--tabula-fg);
	font-size: var(--tabula-font-size);
}

.tabula-workspace-sheet,
.tabula-workspace-loading {
	display: flex;
	flex: 1;
	flex-direction: column;
	min-height: 0;
}

.tabula-workspace-body,
.tabula-workspace-loading {
	animation: tabula-workspace-fade 0.15s ease;
}

.tabula-workspace-loading {
	align-items: center;
	justify-content: center;
	gap: 12px;
	color: var(--tabula-muted);
}

.tabula-workspace-spin {
	width: 26px;
	height: 26px;
	border: 3px solid var(--tabula-head-line);
	border-top-color: var(--tabula-accent);
	border-radius: 50%;
	animation: tabula-workspace-spin 0.8s linear infinite;
}

@keyframes tabula-workspace-spin {
	to {
		transform: rotate(1turn);
	}
}

.tabula-workspace-bar,
.tabula-workspace-find {
	flex: none;
	padding: 2px 8px;
	border-top: 1px solid var(--tabula-line);
}

.tabula-workspace-find {
	padding: 7px 10px;
}

.tabula-workspace-filters {
	border-top: 1px solid var(--tabula-line);
}

.tabula-workspace-body {
	position: relative;
	display: flex;
	flex: 1;
	min-height: 0;
	border-top: 1px solid var(--tabula-head-line);
}

.tabula-workspace .tabula-workspace-grid {
	flex: 1;
	min-width: 0;
	border: 0;
}

.tabula-workspace-panel {
	flex: none;
	width: 320px;
	min-height: 0;
	overflow: hidden;
	border-left: 1px solid var(--tabula-head-line);
}

.tabula-workspace-panel.is-fill {
	width: 372px;
}

.tabula-workspace-panel.is-fill .tabula-fill {
	width: 372px;
}

/* On a phone the panel takes the sheet's place until it is done with. */
.tabula-workspace.is-narrow .tabula-workspace-panel.is-fill {
	position: absolute;
	z-index: 8;
	inset: 0;
	width: auto;
	border-left: 0;
}

.tabula-workspace.is-narrow .tabula-workspace-panel.is-fill .tabula-fill {
	width: auto;
}

.tabula-workspace-panel .tabula-issues {
	width: 320px;
	border: 0;
	border-radius: 0;
}

.tabula-workspace-issues {
	margin-left: 6px;
	font-variant-numeric: tabular-nums;
}

.tabula-workspace-issues.has-errors {
	color: var(--tabula-required);
}

.tabula-workspace-offer {
	display: flex;
	flex: none;
	flex-wrap: wrap;
	align-items: center;
	gap: 6px 10px;
	padding: 7px 12px;
	border-top: 1px solid var(--tabula-line);
	background: var(--tabula-info-bg);
}

.tabula-workspace-offer button {
	height: 28px;
	padding: 0 11px;
	border: 1px solid var(--tabula-head-line);
	border-radius: var(--tabula-radius);
	background: var(--tabula-bg);
	color: inherit;
	font: inherit;
	cursor: pointer;
}

.tabula-workspace-offer button.is-main {
	border-color: transparent;
	background: var(--tabula-accent-text);
	color: var(--tabula-bg);
	font-weight: 600;
}

.tabula-workspace-foot {
	display: flex;
	flex: none;
	align-items: stretch;
	min-width: 0;
	border-top: 1px solid var(--tabula-head-line);
	background: var(--tabula-bg-alt);
}

.tabula-workspace-foot:empty {
	display: none;
}

.tabula-workspace-tabs {
	flex: 1;
	min-width: 0;
}

.tabula-workspace-status {
	flex: none;
	margin-left: auto;
}

@keyframes tabula-workspace-fade {
	from {
		opacity: 0;
	}
}

.tabula-workspace-panel-enter-active,
.tabula-workspace-panel-leave-active {
	transition:
		width 0.22s ease,
		opacity 0.18s ease;
}

.tabula-workspace-panel-enter-from,
.tabula-workspace-panel-leave-to {
	width: 0;
	opacity: 0;
}

.tabula-workspace-offer-enter-active,
.tabula-workspace-offer-leave-active {
	transition:
		opacity 0.16s ease,
		transform 0.16s ease;
}

.tabula-workspace-offer-enter-from,
.tabula-workspace-offer-leave-to {
	opacity: 0;
	transform: translateY(-6px);
}

@media (pointer: coarse) {
	.tabula-workspace-offer button {
		height: 44px;
	}
}

@media (prefers-reduced-motion: reduce) {
	.tabula-workspace-panel-enter-active,
	.tabula-workspace-panel-leave-active,
	.tabula-workspace-offer-enter-active,
	.tabula-workspace-offer-leave-active {
		transition: none;
	}

	.tabula-workspace-body,
	.tabula-workspace-loading {
		animation: none;
	}

	.tabula-workspace-spin {
		animation-duration: 2.4s;
	}
}
</style>
