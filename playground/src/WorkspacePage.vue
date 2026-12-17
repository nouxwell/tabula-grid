<script setup lang="ts">
import {
	ModuleSchema,
	VALUE_SETTINGS,
	type CellClash,
	type CheckAdapter,
	type LookupAdapters,
	type LookupItem,
	type RowEntry,
	type RowInit,
	type RowValues
} from "@nouxwell/tabula-core"
import {
	openGridSheet,
	TabulaChanges,
	TabulaClashes,
	TabulaWorkspace,
	type ArrivingRows,
	type GridSheet,
	type GridTheme,
	type SheetTab,
	type ToolName
} from "@nouxwell/tabula-vue"
import { computed, onMounted, ref, shallowRef, watch } from "vue"

/**
 * `?workspace=1`: the ready-made workspace over two files' worth of rows, as an application that
 * imports files uses it. `&dialog=1` puts it in a dialog with a blurred ground, which holds fixed
 * elements itself; `&rows=0` starts it blank; `&changes=1` lists what changed under it;
 * `&clashes=1` asks which value stays once someone else changed what the user did;
 * `&coming=120` opens the first `rows` of 120, the rest put in by `__workspace.more()`. `&worked=1`
 * adds a column the account fills and nobody types into, and one worked out from two others.
 */
const params = new URLSearchParams(location.search)
const size = Number(params.get("rows") ?? 40)
const coming = Number(params.get("coming") ?? 0)
const worked = params.has("worked")
const theme = (params.get("theme") ?? "light") as GridTheme

const schema = ModuleSchema.from({
	module: "playground.workspace",
	schemaVersion: 1,
	title: "Ürünler",
	fields: [
		{ key: "code", type: "string", label: "Ürün kodu", required: true },
		{ key: "name", type: "string", label: "Ürün açıklaması", required: true },
		{
			key: "unit",
			type: "options",
			label: "Ölçü birimi",
			required: true,
			options: ["ADET", "KG", "KUTU"].map(value => ({ value, label: value })),
			...(params.has("defaults") ? { default: "ADET" } : {})
		},
		{
			key: "account",
			type: "lookup",
			label: "Muhasebe kodu",
			lookup: "account",
			fills: worked ? ["accountName", "accountKind"] : ["accountName"],
			required: true
		},
		{ key: "accountName", type: "string", label: "Hesap adı" },
		{
			key: "cost",
			type: "decimal",
			label: "Son maliyet",
			decimals: 3,
			rules: [
				{ rule: "min", value: "0" },
				{ rule: "maxDecimals", value: 3 }
			]
		},
		{ key: "euro", type: "decimal", label: "EURO", decimals: 3 },
		{ key: "barcode", type: "string", label: "Barkod", rules: [{ rule: "unique" }] },
		...(worked
			? [
					{ key: "accountKind", type: "string" as const, label: "Hesap türü", editable: false },
					{
						key: "both",
						type: "decimal" as const,
						label: "Toplam",
						decimals: 2,
						formula: "[cost] + [euro]"
					}
				]
			: [])
	]
})

function accountValues(index: number): Record<string, string> {
	return { accountName: `Hesap ${index + 1}`, ...(worked ? { accountKind: "Stok" } : {}) }
}

const ACCOUNTS: readonly LookupItem[] = Array.from({ length: 40 }, (_, index) => {
	const label = `150.01.${String(index + 1).padStart(3, "0")}`

	return { id: index + 1, label, description: `Hesap ${index + 1}`, values: accountValues(index) }
})
/** What the adapters were asked: the tests read how often. */
const asked = { search: [] as string[], resolve: [] as number[], check: [] as number[] }
const downloads = ref(0)
const sources = { account: { label: "Hesap planı", count: 2240 } }
const tools: ToolName[] = [
	"history",
	"marks",
	"align",
	"decimals",
	"bulk",
	"find",
	"columns",
	"view",
	"help",
	"download",
	"rows"
]
const lookups: LookupAdapters = {
	search: async ({ query, limit, offset = 0 }) => {
		asked.search.push(query)

		const found = ACCOUNTS.filter(item => item.label.includes(query) || (item.description ?? "").includes(query))

		return { items: found.slice(offset, offset + limit), more: found.length > offset + limit }
	},
	resolve: async ({ labels }) => {
		asked.resolve.push(labels.length)

		return { matches: labels.map(label => ({ label, items: ACCOUNTS.filter(item => item.label === label) })) }
	}
}

/** A barcode another product of the system has: only the backend can tell. */
const check: CheckAdapter = {
	fields: ["barcode"],
	check: async rows => {
		asked.check.push(rows.length)

		return rows
			.filter(row => row.values.barcode === "869-TAKEN")
			.map(row => ({ rowId: row.rowId, field: "barcode", message: "Bu barkod başka bir üründe kullanılıyor." }))
	}
}

function fileRows(file: number, from = 0, count = size): RowInit[] {
	return Array.from({ length: count }, (_, at) => from + at).map(index => ({
		...(coming > 0 ? { rowId: `p${index + 1}` } : {}),
		values: {
			code: `URN-${file}${String(index + 1).padStart(3, "0")}`,
			name: `Örnek ürün ${index + 1}`,
			unit: "ADET",
			// Every fourth lacks one, as a file exported before the field was required does.
			...(index % 4 === 3 ? {} : { account: index === 1 ? "999.99.999" : "150.01.001" }),
			cost: String(index + 1),
			euro: "10",
			// One in five has a barcode of its own.
			...(index % 5 === 1 ? { barcode: `869-${file}${index}` } : {})
		}
	}))
}

const open = new Map<string, GridSheet>()
const active = ref("1")
const sheet = shallowRef<GridSheet | null>(null)
const notices = ref<string[]>([])
const arriving = shallowRef<ArrivingRows | null>(coming > size ? { done: size, total: coming } : null)
const resumed = ref(0)
const clashes = shallowRef<readonly CellClash[]>([])

/** Someone else at work: the first `count` rows have another price, or `values`, which the sheet is told of. */
async function someoneElse(count: number, values: RowValues = { euro: "55" }): Promise<void> {
	const { value: made } = sheet

	if (made) {
		const rows = made.store
			.rowIds()
			.slice(0, count)
			.map(rowId => ({ rowId, values: { ...made.store.values(rowId), ...values } }))

		clashes.value = (await made.refresh(rows, { settle: true })).clashes
	}
}

/** The next page of rows, as a backend would give it. */
async function more(count: number): Promise<void> {
	const done = arriving.value?.done ?? coming

	await sheet.value?.load(fileRows(1, done, count) as RowEntry[])
	arriving.value = done + count >= coming ? null : { done: done + count, total: coming }
}

function stopComing(refreshing = false): void {
	arriving.value = arriving.value && { ...arriving.value, failed: true, refreshing }
}

const tabs = computed<SheetTab[]>(() =>
	["1", "2"].map(id => ({
		id,
		name: `liste-0${id}`,
		changed: (active.value === id ? sheet.value : open.get(id))?.counts.changed !== 0 && open.has(id)
	}))
)

async function sheetOf(id: string): Promise<GridSheet> {
	const known = open.get(id)

	if (known) {
		return known
	}

	const made = await openGridSheet({
		schema,
		settings: VALUE_SETTINGS.tr,
		lookups,
		check,
		...(size > 0 ? { rows: fileRows(Number(id)) } : {})
	})

	open.set(id, made)

	return made
}

async function show(id: string): Promise<void> {
	sheet.value = open.get(id) ?? null

	if (!sheet.value) {
		const made = await sheetOf(id)

		if (active.value === id) {
			sheet.value = made
		}
	}
}

watch(active, id => void show(id))
onMounted(async () => {
	await show("1")
	window.__workspace = {
		someoneElse,
		sheet: () => sheet.value,
		notices: () => notices.value,
		downloads: () => downloads.value,
		resumed: () => resumed.value,
		more,
		stopComing,
		asked
	}
})
</script>

<template>
	<div :class="params.get('dialog') ? 'dialog' : 'page'">
		<TabulaWorkspace
			v-model:active="active"
			:sheet="sheet"
			:tabs="tabs"
			:theme="theme"
			:tools="tools"
			:sources="sources"
			:sheet-of="sheetOf"
			:fixed-rows="params.get('fixed') === '1'"
			:arriving="arriving"
			locale="tr"
			@notice="text => notices.push(text)"
			@download="downloads++"
			@resume="resumed++"
		/>
		<TabulaChanges
			v-if="sheet && params.get('changes')"
			class="changes"
			:sheet="sheet"
			:theme="theme"
			detail-field="name"
		/>
		<div v-if="sheet && params.get('clashes') && clashes.length > 0" class="asks">
			<TabulaClashes
				:sheet="sheet"
				:clashes="clashes"
				:theme="theme"
				name-field="name"
				detail-field="code"
				closable
				@close="clashes = []"
			>
				<template #actions="{ mine }">
					<button type="button" class="save" v-text="`Kaydet ${mine}`" />
				</template>
			</TabulaClashes>
		</div>
	</div>
</template>

<style>
body {
	margin: 0;
	font-family: system-ui, sans-serif;
}

.page {
	display: flex;
	flex-direction: column;
	height: 100vh;
}

.page .tabula-workspace {
	flex: 1;
	min-height: 0;
}

.changes {
	height: 300px;
}

.asks {
	position: fixed;
	inset: 20px;
	z-index: 20;
	display: flex;
	flex-direction: column;
	max-width: 960px;
	max-height: calc(100vh - 40px);
	margin: auto;
	height: fit-content;
	border: 1px solid #ccd2da;
	border-radius: 10px;
	overflow: hidden;
}

.dialog {
	position: absolute;
	inset: 60px 80px;
	border: 1px solid #ccd2da;
	border-radius: 10px;
	overflow: hidden;
	backdrop-filter: blur(6px);
}
</style>
