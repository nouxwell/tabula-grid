<script setup lang="ts">
import {
	arrangeColumns,
	digitsFor,
	isAdjustable,
	MARK_COLORS,
	MAX_SHOWN_DECIMALS,
	withColumnFormat,
	type Adjustment,
	type ColumnAlign,
	type MarkColor
} from "@nouxwell/tabula-core"
import { computed, onBeforeUnmount, onMounted, ref, type PropType } from "vue"
import ClearableInput from "./ClearableInput.vue"
import { GRID_TEXT, SHORTCUTS, TOOLBAR_TEXT, type GridLocale } from "./messages.js"
import type { GridSheet, ShownRows } from "./sheet.js"
import type TabulaGrid from "./TabulaGrid.vue"
import ToolMenu, { type ToolMenuItem } from "./ToolMenu.vue"
import type { GridTheme, ToolName } from "./types.js"

/**
 * A spreadsheet's toolbar over a sheet: undo, bold, colours, alignment and decimals, changes to many
 * cells at once, find, the columns shown, zoom, and which rows are shown. It works on the cells
 * selected in `grid` and on `sheet`, both the application's. Its own menus and icons: it needs no
 * other component library.
 *
 * On a narrow page the tools scroll sideways in their row; on a touch screen each is a finger wide.
 * The default slot puts the application's own tools after them.
 */
const props = defineProps({
	/** The grid it works on: its template ref. */
	grid: { type: Object as PropType<InstanceType<typeof TabulaGrid> | null>, default: null },
	/** The sheet drawn, from `createGridSheet`. */
	sheet: { type: Object as PropType<GridSheet>, required: true },
	/** Which tools there are, for an application that wants fewer. All of them by default. */
	tools: {
		type: Array as PropType<readonly ToolName[]>,
		default: () => ["history", "marks", "align", "decimals", "bulk", "find", "columns", "view", "help", "rows"]
	},
	/** Whether the page has `TabulaColumnFill` to open: the bulk menu then offers it. */
	columnFill: { type: Boolean, default: false },
	/**
	 * More of the sheet's rows are still coming: what needs all of them, such as find and filling a
	 * column, waits, and the choice of rows gives its place up.
	 */
	partial: { type: Boolean, default: false },
	locale: { type: String as PropType<GridLocale>, default: "tr" },
	theme: { type: String as PropType<GridTheme>, default: "light" }
})

const emit = defineEmits<{
	/** What a tool did, to say to the user, such as "12 hücre değişti". */
	notice: [text: string]
	/** Filling a column was chosen: the page opens `TabulaColumnFill`. */
	fillColumn: []
	/** The `download` tool was pressed: the page writes the file. */
	download: []
}>()

/** Whether the find strip is open: bind it to `TabulaFind`'s. */
const findOpen = defineModel<boolean>("findOpen", { default: false })
/** How large the sheet is drawn: bind it to the grid's. */
const zoom = defineModel<number>("zoom", { default: 1 })
/** Whether the grid draws its row of totals: bind it to the grid's. */
const totals = defineModel<boolean>("totals", { default: false })

const bar = ref<HTMLElement | null>(null)
/** Too narrow for words beside the icons. */
const tight = ref(false)
let sizes: ResizeObserver | null = null

onMounted(() => {
	sizes = new ResizeObserver(() => (tight.value = (bar.value?.clientWidth ?? 0) < WORDS_FROM))

	if (bar.value) {
		sizes.observe(bar.value)
	}
})
onBeforeUnmount(() => sizes?.disconnect())

/** Pixels from which the tools carry their names. */
const WORDS_FROM = 1180
const ZOOMS = [0.8, 0.9, 1, 1.1, 1.25, 1.5] as const
const STEPS = ["0.01", "0.1", "1", "5", "10", "100"] as const
const MAC = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform)

const words = computed(() => TOOLBAR_TEXT[props.locale])
const has = (tool: ToolName): boolean => props.tools.includes(tool)
const marks = computed(() => props.grid?.selectionMarks ?? null)
const comma = computed(() => props.sheet.settings.decimalSeparator)

function word(name: string, values: Readonly<Record<string, string>> = {}): string {
	return Object.entries(values).reduce(
		(text, [key, value]) => text.replace(`{${key}}`, value),
		words.value[name] ?? name
	)
}

function count(value: number): string {
	return value.toLocaleString(props.locale === "tr" ? "tr-TR" : "en-US")
}

/** "Mod+D" as this keyboard writes it. */
function shortcut(text: string): string {
	return text.replaceAll("Mod+", MAC ? "⌘" : "Ctrl+")
}

function keys(key: string): string {
	return MAC ? `⌘${key}` : `Ctrl+${key}`
}

// ---------------------------------------------------------------- how the cells look

function toggleMark(style: "bold" | "italic"): void {
	props.grid?.toggleSelection(style)
	props.grid?.focus()
}

function colorItems(kind: "fill" | "color"): ToolMenuItem[] {
	const current = marks.value?.[kind] ?? null

	return [
		...MARK_COLORS.map(color => ({
			key: color,
			label: word(`color_${color}`),
			ticked: current === color,
			swatch:
				kind === "fill"
					? `color-mix(in srgb, var(--tabula-mark-${color}) 30%, var(--tabula-bg))`
					: `var(--tabula-mark-${color})`
		})),
		{ key: "line", label: "", kind: "line" as const },
		{ key: "none", label: word("noColor") }
	]
}

function chooseColor(kind: "fill" | "color", key: string): void {
	props.grid?.markSelection({ [kind]: key === "none" ? null : (key as MarkColor) })
	props.grid?.focus()
}

/** The bar under a colour's button: the colour the cells have, striped when they differ. */
function colorBar(kind: "fill" | "color"): string {
	const current = marks.value?.[kind] ?? null

	return current === null || current === "mixed" ? "transparent" : `var(--tabula-mark-${current})`
}

const align = computed<ColumnAlign | null>(() => {
	const key = props.grid?.cell?.field.key

	return key ? (props.sheet.columns.value.formats?.[key]?.align ?? null) : null
})
const alignItems = computed<ToolMenuItem[]>(() =>
	(["left", "center", "right"] as const).map(key => ({
		key,
		label: word(`align_${key}`),
		ticked: align.value === key
	}))
)

/** The columns the selection spans, aligned; the same alignment again takes it off. */
function chooseAlign(key: string): void {
	const fields = props.grid?.selectedFields() ?? []
	const current = props.sheet.columns.value
	const again = fields.every(field => current.formats?.[field]?.align === key)

	// The sheet is the application's and made to be written to: its refs, not the prop, change.
	const { columns } = props.sheet

	columns.value = fields.reduce(
		(layout, field) => withColumnFormat(layout, field, { align: again ? undefined : (key as ColumnAlign) }),
		current
	)
	props.grid?.focus()
}

/** One digit more or fewer after the point in the number columns selected: how they show, never what they hold. */
function stepDecimals(by: 1 | -1): void {
	const { columns, schema, settings } = props.sheet
	const fields = (props.grid?.selectedFields() ?? []).filter(key => isAdjustable(schema.field(key)))

	if (fields.length === 0) {
		emit("notice", word("numbersOnly"))

		return
	}

	columns.value = fields.reduce((layout, key) => {
		const now = layout.formats?.[key]?.decimals ?? digitsFor(schema.field(key), settings)

		return withColumnFormat(layout, key, { decimals: Math.min(MAX_SHOWN_DECIMALS, Math.max(0, now + by)) })
	}, columns.value)
	props.grid?.focus()
}

function clearFormat(): void {
	props.grid?.clearSelectionMarks()
	props.grid?.focus()
}

// ---------------------------------------------------------------- many cells at once

/** Why a tool waits while rows are still coming. */
const waiting = computed(() => GRID_TEXT[props.locale].arrivingItem ?? "")

/** The amount being asked for, in place of the bulk menu's items. */
const asking = ref<"percent" | "add" | null>(null)
const amount = ref("")
const wrong = ref(false)

const bulkItems = computed<ToolMenuItem[]>(() => {
	// Read so the items follow the selection.
	void props.grid?.selected

	const blanks = props.grid?.columnBlanks() ?? null

	return [
		{ key: "cells", label: word("onSelected"), kind: "heading" },
		{ key: "percent", label: word("percent"), stay: true },
		{ key: "add", label: word("add"), stay: true },
		{ key: "round-line", label: word("round"), kind: "heading" },
		...STEPS.map(step => ({
			key: `round:${step}`,
			label: word("roundTo", { step: step.replace(".", comma.value) })
		})),
		{ key: "column-line", label: "", kind: "line" },
		...(props.columnFill ? [{ key: "fillColumn", label: word("fillColumn"), disabled: props.partial }] : []),
		{
			key: "blanks",
			label: props.partial
				? waiting.value
				: blanks
					? word("fillBlanks", { n: count(blanks.count), field: blanks.label })
					: word("fillBlanksNone"),
			disabled: !blanks || blanks.count === 0
		},
		{ key: "rows-line", label: "", kind: "line" },
		{ key: "remove", label: word("removeRows"), shortcut: keys("−"), danger: true }
	]
})

function adjust(adjustment: Adjustment): void {
	const changed = props.grid?.adjustSelection(adjustment) ?? 0

	emit("notice", changed > 0 ? word("changed", { n: count(changed) }) : word("nothingChanged"))
	props.grid?.focus()
}

function chooseBulk(key: string): void {
	if (key === "percent" || key === "add") {
		asking.value = key
		amount.value = ""
		wrong.value = false
	} else if (key === "fillColumn") {
		emit("fillColumn")
	} else if (key === "blanks") {
		const filled = props.grid?.fillBlanks() ?? 0

		emit("notice", word("changed", { n: count(filled) }))
		props.grid?.focus()
	} else if (key === "remove") {
		props.grid?.removeRows()
		props.grid?.focus()
	} else {
		adjust({ kind: "round", step: key.slice("round:".length) })
	}
}

/** "5", "-2,5", "%5": a number with a comma or a point and a sign, nothing else. */
function applyAmount(close: () => void): void {
	const text = amount.value.replace(/[\s%]/g, "").replace(",", ".")
	const kind = asking.value

	if (!kind || !/^[+-]?\d+(\.\d+)?$/.test(text)) {
		wrong.value = true

		return
	}

	close()
	adjust({ kind, by: text.replace(/^\+/, "") })
}

// ---------------------------------------------------------------- the columns and the view

const hidden = computed(() => new Set(props.sheet.columns.value.hidden ?? []))
const pinned = computed(() => new Set(props.sheet.columns.value.pinned ?? []))
/** Every column, in the order they stand, the hidden ones in their places. */
const columnList = computed(
	() => arrangeColumns(props.sheet.schema.fields, { ...props.sheet.columns.value, hidden: [] }).fields
)

function setColumn(list: "hidden" | "pinned", key: string, on: boolean): void {
	const { columns } = props.sheet
	const others = (columns.value[list] ?? []).filter(each => each !== key)

	columns.value = Object.freeze({ ...columns.value, [list]: on ? [...others, key] : others })
}

function showAll(): void {
	const { columns } = props.sheet

	columns.value = Object.freeze({ ...columns.value, hidden: [] })
}

const viewItems = computed<ToolMenuItem[]>(() => [
	{ key: "zoom-title", label: word("zoom"), kind: "heading" },
	...ZOOMS.map(step => ({
		key: `zoom:${step}`,
		label: props.locale === "tr" ? `%${Math.round(step * 100)}` : `${Math.round(step * 100)}%`,
		ticked: Math.abs(step - zoom.value) < 0.001
	})),
	{ key: "totals-line", label: "", kind: "line" },
	{ key: "totals", label: word("totals"), ticked: totals.value }
])

function chooseView(key: string): void {
	if (key === "totals") {
		totals.value = !totals.value
	} else {
		zoom.value = Number(key.slice("zoom:".length)) || 1
	}
}

const rowChoices = computed<{ readonly key: ShownRows; readonly label: string; readonly disabled: boolean }[]>(() => {
	const { counts, shown } = props.sheet

	return [
		{ key: "all", label: word("rowsAll", { n: count(counts.rows) }), disabled: false },
		{
			key: "changed",
			label: word("rowsChanged", { n: count(counts.changed) }),
			disabled: counts.changed === 0 && shown.value !== "changed"
		},
		{
			key: "issues",
			label: word("rowsIssues", { n: count(counts.errorRows) }),
			disabled: counts.errorRows === 0 && shown.value !== "issues"
		}
	]
})

/** Pressed again, the rows are taken anew: as they are now. */
function showRows(which: ShownRows): void {
	const { shown, view } = props.sheet

	if (shown.value === which) {
		view.refresh()
	} else {
		shown.value = which
	}

	props.grid?.focus()
}
</script>

<template>
	<div
		ref="bar"
		class="tabula-tools tabula-theme tabula-scroll"
		:class="{ 'is-tight': tight }"
		role="toolbar"
		:aria-label="word('toolbar')"
		:data-tabula-theme="theme"
	>
		<template v-if="has('history')">
			<button
				type="button"
				class="tabula-tool-button"
				:aria-label="word('undo')"
				:title="`${word('undo')} (${keys('Z')})`"
				:disabled="!sheet.canUndo.value"
				@click="grid?.undo()"
			>
				<svg viewBox="0 0 24 24" aria-hidden="true">
					<path d="M9 14 4 9l5-5" />
					<path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
				</svg>
			</button>
			<button
				type="button"
				class="tabula-tool-button"
				:aria-label="word('redo')"
				:title="`${word('redo')} (${keys('Y')})`"
				:disabled="!sheet.canRedo.value"
				@click="grid?.redo()"
			>
				<svg viewBox="0 0 24 24" aria-hidden="true">
					<path d="m15 14 5-5-5-5" />
					<path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13" />
				</svg>
			</button>
			<span class="tabula-tool-sep" aria-hidden="true" />
		</template>
		<template v-if="has('marks')">
			<button
				type="button"
				class="tabula-tool-button"
				data-tool="bold"
				:class="{ 'is-pressed': marks?.bold }"
				:aria-label="word('bold')"
				:aria-pressed="marks?.bold === true"
				:title="`${word('bold')} (${keys('B')})`"
				@click="toggleMark('bold')"
			>
				<strong v-text="word('boldLetter')" />
			</button>
			<button
				type="button"
				class="tabula-tool-button"
				data-tool="italic"
				:class="{ 'is-pressed': marks?.italic }"
				:aria-label="word('italic')"
				:aria-pressed="marks?.italic === true"
				:title="`${word('italic')} (${keys('I')})`"
				@click="toggleMark('italic')"
			>
				<em v-text="word('italicLetter')" />
			</button>
			<ToolMenu
				data-tool="color"
				:label="word('color')"
				:items="colorItems('color')"
				@choose="key => chooseColor('color', key)"
			>
				<span class="tabula-tool-colored">
					<strong>A</strong>
					<i :class="{ 'is-mixed': marks?.color === 'mixed' }" :style="{ background: colorBar('color') }" />
				</span>
			</ToolMenu>
			<ToolMenu
				data-tool="fill"
				:label="word('fill')"
				:items="colorItems('fill')"
				@choose="key => chooseColor('fill', key)"
			>
				<span class="tabula-tool-colored">
					<svg viewBox="0 0 24 24" aria-hidden="true">
						<path d="m5 11 7-7 7 7-7 7z" />
						<path d="M5 11h14" />
						<path
							d="M20 16c.9 1.200 1.300 1.900 1.300 2.600a1.300 1.300 0 0 1-2.600 0c0-.7.4-1.400 1.300-2.600z"
						/>
					</svg>
					<i :class="{ 'is-mixed': marks?.fill === 'mixed' }" :style="{ background: colorBar('fill') }" />
				</span>
			</ToolMenu>
		</template>
		<ToolMenu
			v-if="has('align')"
			data-tool="align"
			:label="word('align')"
			:items="alignItems"
			@choose="chooseAlign"
		>
			<svg viewBox="0 0 24 24" aria-hidden="true">
				<path v-if="align === 'right'" d="M4 6h16M10 12h10M7 18h13" />
				<path v-else-if="align === 'center'" d="M4 6h16M7 12h10M5.500 18h13" />
				<path v-else d="M4 6h16M4 12h10M4 18h13" />
			</svg>
		</ToolMenu>
		<template v-if="has('decimals')">
			<button
				type="button"
				class="tabula-tool-button"
				data-tool="fewer"
				:aria-label="word('fewerDecimals')"
				:title="word('fewerDecimals')"
				@click="stepDecimals(-1)"
			>
				<span class="tabula-tool-digits" v-text="`←${comma}0`" />
			</button>
			<button
				type="button"
				class="tabula-tool-button"
				data-tool="more"
				:aria-label="word('moreDecimals')"
				:title="word('moreDecimals')"
				@click="stepDecimals(1)"
			>
				<span class="tabula-tool-digits" v-text="`${comma}00→`" />
			</button>
		</template>
		<button
			v-if="has('marks')"
			type="button"
			class="tabula-tool-button"
			data-tool="clear"
			:aria-label="word('clearFormat')"
			:title="word('clearFormat')"
			@click="clearFormat"
		>
			<svg viewBox="0 0 24 24" aria-hidden="true">
				<path d="m7 20-4-4L13 6l7 7-7 7z" />
				<path d="M20 20H7M9 10l7 7" />
			</svg>
		</button>
		<span
			v-if="has('bulk') || has('find') || has('columns') || has('view')"
			class="tabula-tool-sep"
			aria-hidden="true"
		/>
		<ToolMenu
			v-if="has('bulk')"
			data-tool="bulk"
			:label="word('bulk')"
			:items="bulkItems"
			:panel="asking !== null"
			@choose="chooseBulk"
			@close="asking = null"
		>
			<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16zM13 7l4 4" /></svg>
			<span class="tabula-tool-text" v-text="word('bulk')" />
			<template #panel="{ close }">
				<form class="tabula-tool-form" @submit.prevent="applyAmount(close)">
					<label>
						<span v-text="word(asking === 'percent' ? 'percentAsk' : 'addAsk')" />
						<ClearableInput
							v-model="amount"
							:locale="locale"
							type="text"
							inputmode="decimal"
							autocomplete="off"
							:placeholder="asking === 'percent' ? '5' : `2${comma}50`"
							:aria-invalid="wrong"
							@input="wrong = false"
						/>
					</label>
					<p :class="{ 'is-wrong': wrong }" v-text="word(wrong ? 'amountWrong' : 'amountHint')" />
					<button type="submit" class="tabula-tool-apply" v-text="word('apply')" />
				</form>
			</template>
		</ToolMenu>
		<button
			v-if="has('find')"
			type="button"
			class="tabula-tool-button"
			data-tool="find"
			:class="{ 'is-pressed': findOpen }"
			:aria-label="word('find')"
			:aria-pressed="findOpen"
			:title="partial ? waiting : `${word('find')} (${keys('H')})`"
			:disabled="partial"
			@click="findOpen = !findOpen"
		>
			<svg viewBox="0 0 24 24" aria-hidden="true">
				<circle cx="11" cy="11" r="6.500" />
				<path d="m20 20-4.200-4.200" />
			</svg>
			<span class="tabula-tool-text" v-text="word('find')" />
		</button>
		<ToolMenu v-if="has('columns')" data-tool="columns" :label="word('columns')" panel>
			<svg viewBox="0 0 24 24" aria-hidden="true">
				<rect x="4" y="4" width="16" height="16" rx="2" />
				<path d="M10 4v16M15 4v16" />
			</svg>
			<span class="tabula-tool-text" v-text="word('columns')" />
			<template #panel>
				<ul class="tabula-tool-columns">
					<li v-for="field in columnList" :key="field.key">
						<label>
							<input
								type="checkbox"
								:checked="!hidden.has(field.key)"
								:disabled="!hidden.has(field.key) && hidden.size >= columnList.length - 1"
								@change="setColumn('hidden', field.key, !hidden.has(field.key))"
							/>
							<span v-text="field.label" />
						</label>
						<button
							type="button"
							class="tabula-tool-pin"
							:class="{ 'is-pressed': pinned.has(field.key) }"
							:aria-pressed="pinned.has(field.key)"
							:aria-label="`${word('pin')}: ${field.label}`"
							:title="word('pin')"
							@click="setColumn('pinned', field.key, !pinned.has(field.key))"
						>
							<svg viewBox="0 0 24 24" aria-hidden="true">
								<path d="M9 4h6l-1 6 3 3v2H7v-2l3-3zM12 15v6" />
							</svg>
						</button>
					</li>
				</ul>
				<button
					type="button"
					class="tabula-tool-item"
					:disabled="hidden.size === 0"
					@click="showAll"
					v-text="word('showAll')"
				/>
			</template>
		</ToolMenu>
		<ToolMenu v-if="has('view')" data-tool="view" :label="word('view')" :items="viewItems" @choose="chooseView">
			<span
				class="tabula-tool-digits"
				v-text="locale === 'tr' ? `%${Math.round(zoom * 100)}` : `${Math.round(zoom * 100)}%`"
			/>
		</ToolMenu>
		<button
			v-if="has('download')"
			type="button"
			class="tabula-tool-button"
			data-tool="download"
			:aria-label="word('download')"
			:title="partial ? waiting : word('download')"
			:disabled="partial"
			@click="emit('download')"
		>
			<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11M7.500 11 12 15.500 16.500 11M5 20h14" /></svg>
		</button>
		<ToolMenu v-if="has('help')" data-tool="help" :label="word('help')" panel>
			<svg viewBox="0 0 24 24" aria-hidden="true">
				<circle cx="12" cy="12" r="9" />
				<path d="M9.500 9.500a2.500 2.500 0 1 1 3.500 2.300c-.700.300-1 .800-1 1.600M12 16.500h.01" />
			</svg>
			<template #panel="{ close }">
				<div class="tabula-tool-help">
					<section v-for="group in SHORTCUTS[locale]" :key="group.title">
						<h3 v-text="group.title" />
						<dl>
							<template v-for="[pressed, does] in group.items" :key="pressed">
								<dt><kbd v-text="shortcut(pressed)" /></dt>
								<dd v-text="does" />
							</template>
						</dl>
					</section>
					<button type="button" class="tabula-tool-item" @click="close(true)" v-text="word('close')" />
				</div>
			</template>
		</ToolMenu>
		<slot />
		<span v-if="has('rows') && !partial" class="tabula-tool-rows" role="group" :aria-label="word('rows')">
			<button
				v-for="choice in rowChoices"
				:key="choice.key"
				type="button"
				:data-rows="choice.key"
				:class="{ 'is-pressed': sheet.shown.value === choice.key }"
				:aria-pressed="sheet.shown.value === choice.key"
				:disabled="choice.disabled"
				@click="showRows(choice.key)"
				v-text="choice.label"
			/>
		</span>
	</div>
</template>

<style src="./theme.css"></style>

<style>
.tabula-tools {
	display: flex;
	flex: none;
	align-items: center;
	gap: 2px;
	box-sizing: border-box;
	min-height: 44px;
	padding: 5px 8px;
	overflow-x: auto;
	background: var(--tabula-bg);
	color: var(--tabula-fg);
	font-size: calc(var(--tabula-font-size) + 1px);
}

.tabula-tool {
	display: inline-flex;
	flex: none;
}

.tabula-tool-button {
	display: inline-flex;
	flex: none;
	align-items: center;
	justify-content: center;
	gap: 6px;
	box-sizing: border-box;
	min-width: 32px;
	height: 32px;
	padding: 0 7px;
	border: 0;
	border-radius: var(--tabula-radius);
	background: transparent;
	color: inherit;
	font: inherit;
	white-space: nowrap;
	cursor: pointer;
	transition:
		background-color 0.15s ease,
		color 0.15s ease;
}

.tabula-tool-button.has-menu {
	gap: 4px;
	padding-right: 5px;
}

.tabula-tool-button:hover:not(:disabled),
.tabula-tool-button.is-open,
.tabula-tool-rows button:hover:not(:disabled) {
	background: var(--tabula-hover-bg);
}

.tabula-tool-button.is-pressed {
	background: var(--tabula-range-bg);
	color: var(--tabula-accent-text);
}

.tabula-tool-button:focus-visible,
.tabula-tool-rows button:focus-visible,
.tabula-tool-item:focus-visible,
.tabula-tool-pin:focus-visible,
.tabula-tool-apply:focus-visible {
	outline: 2px solid var(--tabula-accent);
	outline-offset: -2px;
}

.tabula-tool-button:disabled,
.tabula-tool-rows button:disabled,
.tabula-tool-item:disabled {
	opacity: 0.45;
	cursor: default;
}

.tabula-tools svg {
	flex: none;
	width: 17px;
	height: 17px;
	fill: none;
	stroke: currentColor;
	stroke-linecap: round;
	stroke-linejoin: round;
	stroke-width: 1.9;
}

.tabula-tools .tabula-tool-chevron {
	width: 11px;
	height: 11px;
	color: var(--tabula-muted);
	transition: transform 0.15s ease;
}

.tabula-tool-button.is-open .tabula-tool-chevron {
	transform: rotate(180deg);
}

.tabula-tool-button em {
	font-family: Georgia, "Times New Roman", serif;
}

.tabula-tool-digits {
	font-size: 0.86em;
	font-weight: 600;
	font-variant-numeric: tabular-nums;
}

.tabula-tool-colored {
	display: inline-flex;
	flex-direction: column;
	align-items: center;
	gap: 1px;
	line-height: 1;
}

.tabula-tool-colored i {
	display: block;
	box-sizing: border-box;
	width: 16px;
	height: 4px;
	border: 1px solid var(--tabula-head-line);
	border-radius: 2px;
}

.tabula-tool-colored i.is-mixed {
	background: repeating-linear-gradient(90deg, var(--tabula-muted) 0 3px, transparent 3px 6px) !important;
}

.tabula-tool-sep {
	flex: none;
	width: 1px;
	height: 20px;
	margin: 0 6px;
	background: var(--tabula-head-line);
}

.tabula-tool-rows {
	display: inline-flex;
	flex: none;
	gap: 2px;
	margin-left: auto;
	padding: 2px;
	border-radius: calc(var(--tabula-radius) + 2px);
	background: var(--tabula-hover-bg);
}

.tabula-tool-rows button {
	height: 28px;
	padding: 0 10px;
	border: 0;
	border-radius: var(--tabula-radius);
	background: transparent;
	color: var(--tabula-muted);
	font: inherit;
	font-size: 0.93em;
	font-variant-numeric: tabular-nums;
	white-space: nowrap;
	cursor: pointer;
	transition: background-color 0.15s ease;
}

.tabula-tool-rows button.is-pressed {
	background: var(--tabula-bg);
	box-shadow: 0 1px 2px rgb(0 0 0 / 14%);
	color: var(--tabula-fg);
	font-weight: 600;
}

/* The menus: over everything, where their button is. */
.tabula-tool-menu {
	position: fixed;
	z-index: 1000;
	box-sizing: border-box;
	min-width: 200px;
	max-width: min(340px, calc(100vw - 16px));
	border: 1px solid var(--tabula-head-line);
	border-radius: calc(var(--tabula-radius) + 2px);
	background: var(--tabula-bg);
	box-shadow: 0 10px 28px rgb(0 0 0 / 18%);
	color: var(--tabula-fg);
}

.tabula-tool-menu-list {
	display: flex;
	flex-direction: column;
	padding: 5px;
	overflow-y: auto;
}

.tabula-tool-item {
	display: flex;
	flex: none;
	align-items: center;
	gap: 9px;
	box-sizing: border-box;
	width: 100%;
	min-height: 32px;
	padding: 5px 9px;
	border: 0;
	border-radius: var(--tabula-radius);
	background: transparent;
	color: inherit;
	font: inherit;
	text-align: left;
	cursor: pointer;
}

.tabula-tool-item:hover:not(:disabled) {
	background: var(--tabula-hover-bg);
}

.tabula-tool-item.is-danger {
	color: var(--tabula-required);
}

.tabula-tool-item-label {
	flex: 1;
}

.tabula-tool-keys {
	flex: none;
	color: var(--tabula-muted);
	font-size: 0.88em;
}

.tabula-tools .tabula-tool-tick {
	width: 15px;
	height: 15px;
	color: var(--tabula-accent-text);
	stroke-width: 2.4;
}

.tabula-tool-swatch {
	flex: none;
	width: 15px;
	height: 15px;
	border: 1px solid var(--tabula-head-line);
	border-radius: 4px;
}

.tabula-tool-heading {
	padding: 7px 9px 4px;
	color: var(--tabula-muted);
	font-size: 0.86em;
	font-weight: 600;
}

.tabula-tool-line {
	flex: none;
	height: 1px;
	margin: 5px 4px;
	background: var(--tabula-head-line);
}

.tabula-tool-form {
	display: flex;
	flex-direction: column;
	gap: 9px;
	width: 250px;
	padding: 8px;
}

.tabula-tool-form label {
	display: flex;
	flex-direction: column;
	gap: 5px;
	font-weight: 600;
}

.tabula-tool-form input {
	box-sizing: border-box;
	width: 100%;
	height: 34px;
	padding: 0 10px;
	border: 1px solid var(--tabula-head-line);
	border-radius: var(--tabula-radius);
	outline: none;
	background: var(--tabula-bg);
	color: inherit;
	font: inherit;
	font-weight: 400;
}

.tabula-tool-form input:focus {
	border-color: var(--tabula-accent);
}

.tabula-tool-form p {
	margin: 0;
	color: var(--tabula-muted);
	font-size: 0.9em;
	line-height: 1.4;
}

.tabula-tool-form p.is-wrong {
	color: var(--tabula-required);
}

.tabula-tool-apply {
	height: 34px;
	border: 0;
	border-radius: var(--tabula-radius);
	background: var(--tabula-accent-text);
	color: var(--tabula-bg);
	font: inherit;
	font-weight: 600;
	cursor: pointer;
}

.tabula-tool-form .tabula-clearable {
	width: 100%;
}

.tabula-tool-help {
	width: 320px;
	max-width: 100%;
	padding: 4px 6px;
	box-sizing: border-box;
}

.tabula-tool-help h3 {
	margin: 10px 0 6px;
	color: var(--tabula-muted);
	font-size: 0.88em;
	font-weight: 600;
}

.tabula-tool-help dl {
	display: grid;
	grid-template-columns: max-content minmax(0, 1fr);
	gap: 5px 12px;
	align-items: center;
	margin: 0;
}

.tabula-tool-help dd {
	margin: 0;
}

.tabula-tool-help kbd {
	display: inline-block;
	padding: 2px 7px;
	border: 1px solid var(--tabula-head-line);
	border-radius: var(--tabula-radius-small);
	background: var(--tabula-bg-alt);
	color: inherit;
	font: inherit;
	font-size: 0.9em;
	white-space: nowrap;
}

.tabula-tool-help .tabula-tool-item {
	justify-content: center;
	margin-top: 10px;
}

.tabula-tool-columns {
	display: flex;
	flex-direction: column;
	margin: 0;
	padding: 0;
	list-style: none;
}

.tabula-tool-columns li {
	display: flex;
	align-items: center;
	border-radius: var(--tabula-radius);
}

.tabula-tool-columns li:hover {
	background: var(--tabula-hover-bg);
}

.tabula-tool-columns label {
	display: flex;
	flex: 1;
	align-items: center;
	gap: 9px;
	min-width: 0;
	min-height: 32px;
	padding: 3px 9px;
	cursor: pointer;
}

.tabula-tool-columns input {
	flex: none;
	width: 16px;
	height: 16px;
	margin: 0;
	accent-color: var(--tabula-accent);
	cursor: pointer;
}

.tabula-tool-pin {
	display: inline-flex;
	flex: none;
	align-items: center;
	justify-content: center;
	width: 32px;
	height: 32px;
	border: 0;
	border-radius: var(--tabula-radius);
	background: transparent;
	color: var(--tabula-muted);
	cursor: pointer;
	opacity: 0.6;
}

.tabula-tool-pin:hover,
.tabula-tool-pin.is-pressed {
	color: var(--tabula-accent-text);
	opacity: 1;
}

.tabula-tool-pin.is-pressed svg {
	fill: currentColor;
}

.tabula-tool-drop-enter-active,
.tabula-tool-drop-leave-active {
	transition:
		opacity 0.13s ease,
		transform 0.13s ease;
}

.tabula-tool-drop-enter-from,
.tabula-tool-drop-leave-to {
	opacity: 0;
	transform: translateY(-4px);
}

/*
 * Words beside the icons only where there is room for them. Told by a class rather than a container
 * query: a container holds fixed elements, and would cut the menus off.
 */
.tabula-tools.is-tight .tabula-tool-text {
	display: none;
}

/* A finger wide on a touch screen. */
@media (pointer: coarse) {
	.tabula-tool-button,
	.tabula-tool-pin {
		min-width: 44px;
		height: 44px;
	}

	.tabula-tool-rows button {
		height: 40px;
	}

	.tabula-tool-item,
	.tabula-tool-columns label {
		min-height: 44px;
	}
}

@media (prefers-reduced-motion: reduce) {
	.tabula-tool-button,
	.tabula-tool-rows button,
	.tabula-tools .tabula-tool-chevron,
	.tabula-tool-drop-enter-active,
	.tabula-tool-drop-leave-active {
		transition: none;
	}
}
</style>
