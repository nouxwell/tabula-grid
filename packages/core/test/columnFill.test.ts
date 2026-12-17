import { describe, expect, it } from "vitest"
import { ModuleSchema, planColumnFill, RowStore, VALUE_SETTINGS, type ColumnFillSource } from "../src/index.js"

const schema = ModuleSchema.from({
	module: "fill",
	schemaVersion: 1,
	fields: [
		{ key: "code", type: "string", label: "Ürün Kodu" },
		{ key: "barcode", type: "string", label: "Barkod" },
		{ key: "price", type: "decimal", label: "Fiyat", decimals: 2 },
		{ key: "day", type: "date", label: "Gün" },
		{ key: "unit", type: "options", label: "Birim", options: [{ value: "PCS", label: "ADET" }] },
		{ key: "note", type: "string", label: "Not", editable: false }
	]
})
const settings = VALUE_SETTINGS.tr

function setup() {
	return new RowStore({
		rows: [
			{ rowId: "a", values: { code: "URN-1", price: "1234.5" } },
			{ rowId: "b", values: { code: "URN-2", barcode: "869" } },
			{ rowId: "c", values: { barcode: null } },
			{ rowId: "d", values: { code: "URN-4", barcode: "URN-4" } }
		]
	})
}

const plan = (field: string, source: ColumnFillSource, more: object = {}) => {
	const store = setup()

	return planColumnFill({ schema, store, settings, field, source, rowIds: store.rowIds(), ...more })
}
const written = (result: ReturnType<typeof plan>) => result.writes.map(write => [write.rowId, write.value])

describe("planColumnFill", () => {
	it("fills a column from another, and leaves what is there with onlyEmpty", () => {
		const from: ColumnFillSource = { kind: "column", field: "code" }
		const empty = plan("barcode", from, { onlyEmpty: true })

		expect(written(empty)).toEqual([["a", "URN-1"]])
		expect(empty).toMatchObject({ kept: 2, same: 0, locked: 0, nothing: ["c"] })

		const all = plan("barcode", from)

		expect(written(all)).toEqual([
			["a", "URN-1"],
			["b", "URN-2"]
		])
		expect(all).toMatchObject({ kept: 0, same: 1, nothing: ["c"] })
	})

	it("never empties a cell whose source is empty", () => {
		const store = setup()
		const result = planColumnFill({
			schema,
			store,
			settings,
			field: "code",
			source: { kind: "column", field: "barcode" },
			rowIds: ["a", "b"]
		})

		expect(result.nothing).toEqual(["a"])
		expect(result.writes).toEqual([{ rowId: "b", field: "code", value: "869" }])
	})

	it("carries a value between kinds as copying and pasting would", () => {
		expect(written(plan("barcode", { kind: "column", field: "price" }, { onlyEmpty: true }))).toEqual([
			["a", "1.234,50"]
		])
	})

	it("reads one value as if typed", () => {
		expect(plan("price", { kind: "value", text: "12,5" }).writes[0]?.value).toBe("12.5")
		expect(plan("unit", { kind: "value", text: "adet" }).writes).toHaveLength(4)
		expect(plan("unit", { kind: "value", text: "adet" }).writes[0]?.value).toBe("PCS")
	})

	it("counts on from the first value, over the rows it writes", () => {
		expect(written(plan("price", { kind: "series", from: "7" })).map(([, value]) => value)).toEqual([
			"7",
			"8",
			"9",
			"10"
		])
		expect(written(plan("barcode", { kind: "series", from: "BRK-009" }, { onlyEmpty: true }))).toEqual([
			["a", "BRK-009"],
			["c", "BRK-010"]
		])
		expect(plan("day", { kind: "series", from: "30.12.2026" }).writes.map(write => write.value)).toEqual([
			"2026-12-30",
			"2026-12-31",
			"2027-01-01",
			"2027-01-02"
		])
	})

	it("writes what is worked out for each row, and counts the rows with nothing", () => {
		const result = plan("barcode", { kind: "work", work: rowId => (rowId === "a" ? "X" : undefined) })

		expect(written(result)).toEqual([["a", "X"]])
		expect(result.nothing).toEqual(["b", "c", "d"])
	})

	it("leaves a cell that cannot be written", () => {
		expect(plan("note", { kind: "value", text: "x" })).toMatchObject({ writes: [], locked: 4 })
		expect(
			plan("barcode", { kind: "value", text: "x" }, { editable: (rowId: string) => rowId !== "a" })
		).toMatchObject({ locked: 1 })
	})
})
