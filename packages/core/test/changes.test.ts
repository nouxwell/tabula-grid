import { describe, expect, it } from "vitest"
import {
	LOAD_ORIGIN,
	ModuleSchema,
	patchClashes,
	REFRESH_ORIGIN,
	RowStore,
	RowView,
	rowsChanged,
	SheetChanges,
	UndoHistory,
	type RowInit
} from "../src/index"

const schema = ModuleSchema.from({
	module: "changes",
	schemaVersion: 1,
	fields: [
		{ key: "product", type: "lookup", lookup: "product", required: true },
		{ key: "sku", type: "string", editable: false, submit: false },
		{ key: "price", type: "money", decimals: 2 },
		{
			key: "channels",
			type: "options",
			multiple: true,
			options: [{ value: "store" }, { value: "web" }]
		},
		{ key: "doubled", type: "money", submit: false, formula: "[price] * 2" }
	]
})

const loaded: RowInit[] = [1, 2, 3].map(id => ({
	values: {
		product: { id, label: `Ürün ${id}` },
		sku: `SKU-${id}`,
		price: `${id}0.50`,
		channels: ["store", "web"]
	}
}))

function setup(options: { baseline?: boolean } = {}) {
	let next = 0
	const store = new RowStore({ createRowId: () => `row_${++next}`, rows: loaded })
	const changes = new SheetChanges({
		schema,
		store,
		...(options.baseline ? { baseline: loaded, key: "product" } : {})
	})

	return { store, changes }
}

describe("loading the rest of a sheet's rows", () => {
	const more = (...ids: number[]) =>
		ids.map(id => ({
			rowId: `row_${id}`,
			values: { product: { id, label: `Ürün ${id}` }, price: `${id}0.50` } as never
		}))

	it("puts them under the others as rows the sheet was loaded with", () => {
		const { store, changes } = setup()
		const origins: unknown[] = []

		store.subscribe(change => origins.push(change.origin))
		store.setCell("row_1", "price", "99")

		expect(changes.load(more(3, 4, 5))).toBe(2)
		expect(origins).toEqual([null, LOAD_ORIGIN])
		expect(store.rowIds()).toEqual(["row_1", "row_2", "row_3", "row_4", "row_5"])
		expect(changes.changedRows()).toEqual(["row_1"])
		expect(changes.summary()).toMatchObject({ rows: 1, added: 0, missing: 0 })
		expect(changes.baseline()).toHaveLength(5)

		store.setCell("row_5", "price", "1")

		expect(changes.original("row_5", "price")).toBe("50.50")
		expect(changes.cells().map(cell => [cell.rowId, cell.before, cell.after])).toEqual([
			["row_1", "10.50", "99"],
			["row_5", "50.50", "1"]
		])
	})

	it("is no step to undo, and leaves the steps made before it as they are, both ways", () => {
		const { store, changes } = setup()
		const history = new UndoHistory(store)

		store.setCell("row_1", "price", "99")
		store.removeRows(["row_2"])
		history.undo()
		changes.load(more(4, 5))

		expect(history.canRedo).toBe(true)
		expect(store.rowIds()).toEqual(["row_1", "row_2", "row_3", "row_4", "row_5"])

		history.redo()
		expect(store.rowIds()).toEqual(["row_1", "row_3", "row_4", "row_5"])

		changes.load(more(6))
		history.undo()
		history.undo()

		expect(history.canUndo).toBe(false)
		expect(store.get("row_1", "price")).toBe("10.50")
		expect(store.rowIds()).toEqual(["row_1", "row_2", "row_3", "row_4", "row_5", "row_6"])
	})

	it("shows them where a filter keeps them", () => {
		const { store, changes } = setup()
		const view = new RowView(store)

		view.filter(rowId => Number(String(store.get(rowId, "price"))) > 25)
		changes.load(more(4, 5).map((row, index) => (index === 0 ? { ...row, values: { price: "1" } as never } : row)))

		expect(Array.from({ length: view.size }, (_, at) => view.rowIdAt(at))).toEqual(["row_3", "row_5"])
	})
})

describe("refreshing a sheet", () => {
	/** The backend's row as it was loaded, with some of it changed since. */
	const now = (id: number, change: Record<string, unknown> = {}) => ({
		rowId: `row_${id}`,
		values: { ...loaded[id - 1]!.values, ...change } as never
	})

	it("brings in what others changed, as no change of the user's", () => {
		const { store, changes } = setup()
		const origins: unknown[] = []

		store.subscribe(change => origins.push(change.origin))

		const refreshed = changes.refresh([now(1, { price: "99" }), now(2), now(3, { sku: "SKU-YENİ" })])

		expect(refreshed).toEqual({ updated: 2, clashes: [] })
		expect(store.get("row_1", "price")).toBe("99")
		expect(store.get("row_3", "sku")).toBe("SKU-YENİ")
		expect(changes.summary().rows).toBe(0)
		// One change, whatever the number of cells.
		expect(origins).toEqual([REFRESH_ORIGIN])
	})

	it("keeps the user's value beside someone else's change of another cell", () => {
		const { store, changes } = setup()

		store.setCell("row_1", "price", "25")

		expect(changes.refresh([now(1, { channels: ["web"] })])).toEqual({ updated: 1, clashes: [] })
		expect(store.get("row_1", "price")).toBe("25")
		expect(store.get("row_1", "channels")).toEqual(["web"])
		expect(changes.cells()).toMatchObject([{ rowId: "row_1", field: "price", before: "10.50", after: "25" }])
	})

	it("finds the cells both changed, and finds them again until they are settled", () => {
		const { store, changes } = setup()

		store.setCells([
			{ rowId: "row_1", field: "price", value: "25" },
			{ rowId: "row_2", field: "price", value: "30" }
		])

		const clash = { rowId: "row_1", field: "price", before: "10.50", theirs: "12", mine: "25" }

		// Both put the same in row 2: nothing left to send there.
		expect(changes.refresh([now(1, { price: "12" }), now(2, { price: "30.00" })]).clashes).toEqual([clash])
		expect(changes.hasChanges("row_2")).toBe(false)
		expect(store.get("row_1", "price")).toBe("25")
		expect(changes.original("row_1", "price")).toBe("10.50")

		expect(changes.refresh([now(1, { price: "12" })], { settle: true }).clashes).toEqual([clash])
		expect(changes.original("row_1", "price")).toBe("12")
		expect(changes.refresh([now(1, { price: "12" })]).clashes).toEqual([])

		// Taking theirs leaves nothing to send.
		store.setCell("row_1", "price", "12")
		expect(changes.hasChanges("row_1")).toBe(false)
	})

	it("passes over rows the sheet does not have, and compares values as the backend reads them", () => {
		const { store, changes } = setup()

		store.removeRows(["row_3"])

		expect(
			changes.refresh([now(1, { price: "10.5", channels: ["web", "store"] }), now(3, { price: "1" })])
		).toEqual({ updated: 0, clashes: [] })
		expect(store.size).toBe(2)
	})
})

describe("SheetChanges", () => {
	it("marks a cell that holds other than it did, and only the fields that are sent", () => {
		const { store, changes } = setup()

		expect(changes.summary()).toEqual({ rows: 0, cells: 0, added: 0, missing: 0 })

		store.setCell("row_2", "price", "25")
		store.setCell("row_2", "sku", "SKU-X")

		expect(changes.isChanged("row_2", "price")).toBe(true)
		expect(changes.isChanged("row_2", "sku")).toBe(false)
		expect(changes.hasChanges("row_1")).toBe(false)
		expect(changes.changedRows()).toEqual(["row_2"])
		expect(changes.summary()).toEqual({ rows: 1, cells: 1, added: 0, missing: 0 })
	})

	it("compares values as the backend reads them, and drops the mark when the value comes back", () => {
		const { store, changes } = setup()

		// The same number written another way, the same options in another order.
		store.setCell("row_1", "price", "10.5")
		store.setCell("row_1", "channels", ["web", "store"])

		expect(changes.hasChanges("row_1")).toBe(false)

		store.setCell("row_1", "price", "11")
		expect(changes.isChanged("row_1", "price")).toBe(true)

		store.setCell("row_1", "price", "10.50")
		expect(changes.hasChanges("row_1")).toBe(false)
	})

	it("counts a row added as changed, and one taken out as missing, until an undo brings it back", () => {
		const { store, changes } = setup()
		const history = new UndoHistory(store)
		const versions: number[] = []

		changes.subscribe(each => versions.push(each.version))

		const [added] = store.appendRows([{ values: { product: { id: 9, label: "Ürün 9" }, price: "5" } }])

		expect(changes.isAdded(added!)).toBe(true)
		expect(changes.isChanged(added!, "product")).toBe(true)
		// Nothing typed in it: nothing to send.
		expect(changes.isChanged(added!, "channels")).toBe(false)

		store.removeRows(["row_3"])

		expect(changes.summary()).toEqual({ rows: 1, cells: 2, added: 1, missing: 1 })

		history.undo()

		expect(changes.summary()).toMatchObject({ missing: 0 })
		expect(versions.length).toBeGreaterThan(0)
	})

	it("matches rows by a key against the rows as loaded, so a draft opened later shows its changes", () => {
		// The draft's rows have ids of their own; the product says which loaded row each one is.
		const draft = new RowStore({
			rows: [
				{ rowId: "d1", values: { ...loaded[0]!.values } },
				{ rowId: "d2", values: { ...loaded[1]!.values, price: "99" } },
				{ rowId: "d3", values: { ...loaded[2]!.values, product: { id: 7, label: "Ürün 7" } } }
			]
		})
		const changes = new SheetChanges({ schema, store: draft, baseline: loaded, key: "product" })

		expect(changes.hasChanges("d1")).toBe(false)
		expect(changes.isChanged("d2", "price")).toBe(true)
		// Another product: another row, added, while product 3's goes missing.
		expect(changes.isAdded("d3")).toBe(true)
		expect(changes.summary()).toEqual({ rows: 2, cells: 4, added: 1, missing: 1 })
	})

	it("filters a view to the changed rows, and starts again from the sheet as it is", () => {
		const { store, changes } = setup({ baseline: true })
		const view = new RowView(store)

		store.setCell("row_3", "price", "1")
		view.filter(rowsChanged(changes), "changed")

		expect(view.size).toBe(1)
		expect(view.rowIdAt(0)).toBe("row_3")

		changes.reset()

		expect(changes.summary()).toEqual({ rows: 0, cells: 0, added: 0, missing: 0 })
	})

	it("lists each cell changed with what it held, and puts it back in one step", () => {
		const { store, changes } = setup()
		const history = new UndoHistory(store)

		store.setCells([
			{ rowId: "row_2", field: "price", value: "25" },
			{ rowId: "row_2", field: "channels", value: ["web"] },
			{ rowId: "row_3", field: "price", value: null }
		])
		const [added] = store.appendRows([{ values: { price: "1" } }])

		expect(changes.cells()).toEqual([
			{ rowId: "row_2", field: "price", before: "20.50", after: "25", added: false },
			{ rowId: "row_2", field: "channels", before: ["store", "web"], after: ["web"], added: false },
			{ rowId: "row_3", field: "price", before: "30.50", after: null, added: false },
			{ rowId: added, field: "price", before: null, after: "1", added: true }
		])
		expect(changes.original("row_2", "price")).toBe("20.50")
		expect(changes.original(added ?? "", "price")).toBeUndefined()

		changes.restore([
			{ rowId: "row_2", field: "price" },
			{ rowId: "row_3", field: "price" },
			{ rowId: "row_1", field: "price" },
			{ rowId: added ?? "", field: "price" }
		])
		expect(store.get("row_2", "price")).toBe("20.50")
		expect(store.get("row_3", "price")).toBe("30.50")
		expect(changes.cells().map(cell => cell.field)).toEqual(["channels", "price"])

		history.undo()
		expect(store.get("row_2", "price")).toBe("25")
		expect(changes.restore([{ rowId: "row_1", field: "price" }])).toBeNull()
	})

	it("takes the rows an import took as they are, and keeps the others' changes", () => {
		const { store, changes } = setup()

		store.setCell("row_1", "price", "1")
		store.setCell("row_2", "price", "2")
		// Sent, and changed again before the answer came.
		const sent = store.snapshot().filter(row => row.rowId === "row_1")

		store.setCell("row_1", "price", "1.5")
		changes.accept(sent)
		expect(changes.cells()).toMatchObject([
			{ rowId: "row_1", before: "1", after: "1.5" },
			{ rowId: "row_2", before: "20.50", after: "2" }
		])
		store.setCell("row_1", "price", "1")

		changes.accept(["row_1", "gone"])
		expect(changes.changedRows()).toEqual(["row_2"])
		expect(changes.original("row_1", "price")).toBe("1")

		// Made again from what it is compared with, the sheet says the same.
		const again = new SheetChanges({ schema, store, baseline: changes.baseline() })

		expect(again.cells()).toEqual([{ rowId: "row_2", field: "price", before: "20.50", after: "2", added: false }])
	})
})

describe("what is sent of a row", () => {
	it("is the cells changed alone, each with what the user saw in it", () => {
		const { store, changes } = setup()

		store.setCell("row_1", "price", "12.00")
		store.setCell("row_2", "channels", null)

		expect(changes.patches()).toEqual([
			{ rowId: "row_1", added: false, values: { price: "12.00" }, was: { price: "10.50" } },
			{ rowId: "row_2", added: false, values: { channels: null }, was: { channels: ["store", "web"] } }
		])
		expect(changes.patches(["row_2", "row_3"]).map(patch => patch.rowId)).toEqual(["row_2"])
	})

	it("is all a row added holds, which nobody saw before", () => {
		const { store, changes } = setup()
		const [rowId] = store.appendRows([{ values: { price: "5" } }])

		expect(changes.patches()).toEqual([{ rowId, added: true, values: { price: "5" }, was: {} }])
		expect(patchClashes(schema, changes.patches()[0]!, { price: "9" })).toEqual([])
	})

	it("is a new row's too when it is typed into one that was blank, with its defaults", () => {
		const open = ModuleSchema.from({
			module: "hr.employees",
			schemaVersion: 1,
			fields: [
				{ key: "name", type: "string" },
				{ key: "note", type: "string" },
				{ key: "active", type: "bool", default: true }
			]
		})
		const store = new RowStore({ rows: [{ rowId: "a", values: { active: true } }, { rowId: "b" }] })
		const changes = new SheetChanges({ schema: open, store })

		store.setCell("a", "name", "Ada")
		expect(changes.patches()).toEqual([{ rowId: "a", added: true, values: { name: "Ada", active: true }, was: {} }])
	})

	it("is held against what the backend has before it is written", () => {
		const { store, changes } = setup()

		store.setCells([
			{ rowId: "row_1", field: "price", value: "12" },
			{ rowId: "row_1", field: "channels", value: ["web"] }
		])

		const [patch] = changes.patches()
		const now = { product: { id: 1, label: "Ürün 1" }, price: "10.5", channels: ["web", "store"] }

		// As the user saw it, however it is written, and whatever else of the row changed.
		expect(patchClashes(schema, patch!, { ...now, product: { id: 9, label: "Başka" } })).toEqual([])
		// Someone else put the same: nothing to ask.
		expect(patchClashes(schema, patch!, { ...now, price: "12.00" })).toEqual([])
		expect(patchClashes(schema, patch!, { ...now, price: "77", channels: null })).toEqual([
			{ rowId: "row_1", field: "price", before: "10.50", theirs: "77", mine: "12" },
			{ rowId: "row_1", field: "channels", before: ["store", "web"], theirs: null, mine: ["web"] }
		])
	})

	it("is taken as done by its own cells, with what was typed since still a change", () => {
		const { store, changes } = setup()

		store.setCell("row_1", "price", "12")

		const sent = changes.patches()

		store.setCells([
			{ rowId: "row_1", field: "price", value: "13" },
			{ rowId: "row_1", field: "channels", value: ["web"] }
		])
		changes.accept(sent)
		expect(changes.patches()).toEqual([
			{
				rowId: "row_1",
				added: false,
				values: { price: "13", channels: ["web"] },
				was: { price: "12", channels: ["store", "web"] }
			}
		])
		store.setCells([
			{ rowId: "row_1", field: "price", value: "12" },
			{ rowId: "row_1", field: "channels", value: ["store", "web"] }
		])
		expect(changes.changedRows()).toEqual([])
	})

	it("asks of a record once, not of what it fills as well", () => {
		const filled = ModuleSchema.from({
			module: "hr.employees",
			schemaVersion: 1,
			fields: [
				{ key: "code", type: "string", editable: false },
				{ key: "department", type: "lookup", lookup: "department", fills: ["code"] }
			]
		})
		const patch = {
			rowId: "a",
			added: false,
			values: { code: "102", department: { id: 2, label: "Finans" } },
			was: { code: "101", department: { id: 1, label: "Depo" } }
		}

		expect(
			patchClashes(filled, patch, { code: "103", department: { id: 3, label: "Satış" } }).map(
				clash => clash.field
			)
		).toEqual(["department"])
	})
})
