import { ModuleSchema, VALUE_SETTINGS, type LookupAdapters, type RowEntry } from "@nouxwell/tabula-core"
import { describe, expect, it } from "vitest"
import { createGridSheet, openGridSheet } from "../src/sheet"

const schema = ModuleSchema.from({
	module: "hr.employees",
	schemaVersion: 1,
	fields: [
		{ key: "name", type: "string", label: "Ad" },
		{ key: "department", type: "lookup", label: "Departman", lookup: "department", fills: ["code"] },
		{ key: "code", type: "string", label: "Kod", editable: false },
		{ key: "salary", type: "money", label: "Maaş", decimals: 2 },
		{ key: "bonus", type: "percent", label: "Prim" },
		{ key: "total", type: "money", label: "Toplam", decimals: 2, formula: "[salary] * (1 + [bonus] / 100)" },
		{ key: "yearly", type: "money", label: "Yıllık", decimals: 2, formula: "[total] * 12" }
	]
})
const settings = VALUE_SETTINGS.tr
const lookups: LookupAdapters = {
	search: async () => ({ items: [] }),
	resolve: async ({ labels }) => ({
		matches: labels.map(label => ({
			label,
			items: label === "Satış" ? [{ id: 9, label, values: { code: "108" } }] : []
		}))
	})
}
const person = (rowId: string, salary: string): RowEntry => ({
	rowId,
	values: { name: rowId, department: "Satış", salary, bonus: "10" }
})

describe("a sheet put together", () => {
	it("works the schema's formulas out as it opens, which is no change of the user's", () => {
		const sheet = createGridSheet({ schema, settings, rows: [person("a", "1000")] })

		expect(sheet.store.get("a", "total")).toBe("1100")
		expect(sheet.store.get("a", "yearly")).toBe("13200")
		expect(sheet.counts).toMatchObject({ rows: 1, changed: 0, errors: 1 })
		expect(sheet.history.canUndo).toBe(false)
		sheet.dispose()
	})

	it("keeps them worked out as the user types, as one step to undo and one change", () => {
		const sheet = createGridSheet({ schema, settings, rows: [person("a", "1000")] })

		sheet.store.setCell("a", "salary", "2000")
		expect(sheet.store.get("a", "yearly")).toBe("26400")
		expect(sheet.changes.cells().map(cell => cell.field)).toEqual(["salary"])

		sheet.history.undo()
		expect(sheet.store.get("a", "total")).toBe("1100")
		expect(sheet.rowsToSend()).toEqual([])
		sheet.dispose()
	})

	it("works them out in rows that come later, and after what others changed", async () => {
		const sheet = createGridSheet({ schema, settings, lookups, rows: [] })

		await sheet.load([person("a", "1000"), person("b", "500")])
		expect(sheet.store.get("b", "total")).toBe("550")

		await sheet.refresh([person("b", "600")])
		expect(sheet.store.get("b", "total")).toBe("660")
		expect(sheet.rowsToSend()).toEqual([])
		sheet.dispose()
	})

	it("takes the application's own functions, and has no engine without a formula", () => {
		const own = ModuleSchema.from({
			module: "own",
			schemaVersion: 1,
			fields: [
				{ key: "name", type: "string" },
				{ key: "greeting", type: "string", formula: "GREET([name])" }
			]
		})
		const sheet = createGridSheet({
			schema: own,
			settings,
			rows: [{ rowId: "a", values: { name: "Ada" } }],
			functions: {
				GREET: ([name]) => ({ type: "text", value: `Merhaba ${name?.type === "text" ? name.value : ""}` })
			}
		})
		const plain = createGridSheet({
			schema: ModuleSchema.from({ module: "plain", schemaVersion: 1, fields: [{ key: "name", type: "string" }] }),
			settings
		})

		expect(sheet.store.get("a", "greeting")).toBe("Merhaba Ada")
		expect(plain.formulas).toBeNull()
		sheet.dispose()
		plain.dispose()
	})

	it("starts its blank rows with the schema's defaults, and still takes them for blank", () => {
		const schema = ModuleSchema.from({
			module: "item.categories",
			schemaVersion: 1,
			fields: [
				{ key: "name", type: "string", label: "Ad", required: true },
				{ key: "remove", type: "bool", label: "Sil", required: true, default: false }
			]
		})
		const sheet = createGridSheet({ schema, settings, blankRows: 3 })
		const rowIds = sheet.store.rowIds()

		expect(rowIds.map(rowId => sheet.store.get(rowId, "remove"))).toEqual([false, false, false])
		expect(sheet.counts).toMatchObject({ changed: 0, errors: 0 })
		expect(sheet.rowsToSend()).toEqual([])

		sheet.store.setCell(rowIds[0]!, "name", "Boru")
		expect(sheet.rowsToSend()).toHaveLength(1)
		expect(sheet.counts.errors).toBe(0)
	})

	it("stops when it is disposed of", () => {
		const sheet = createGridSheet({ schema, settings, rows: [person("a", "1000")] })

		sheet.dispose()
		sheet.store.setCell("a", "salary", "2000")
		expect(sheet.store.get("a", "total")).toBe("1100")
	})

	it("opens with the records of its names in place and what they fill, none of it a change", async () => {
		const sheet = await openGridSheet({ schema, settings, lookups, rows: [person("a", "1000")] })

		expect(sheet.store.get("a", "department")).toEqual({ id: 9, label: "Satış" })
		expect(sheet.store.get("a", "code")).toBe("108")
		expect(sheet.counts).toMatchObject({ changed: 0, errors: 0 })
		sheet.dispose()
	})
})
