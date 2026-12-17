import { fillValues } from "./fill.js"
import type { CellWrite, RowId, RowStore } from "./rows.js"
import type { FieldSchema, FieldType, ModuleSchema } from "./schema.js"
import { sameValue, type CellValue } from "./value.js"
import { formatCell } from "./values/format.js"
import { readInput } from "./values/read.js"
import type { ValueSettings } from "./values/settings.js"

/**
 * Filling a column's cells in one go: from another column, with one value, with numbers that count
 * on, or with what is worked out for each row. Planned first and written after, so a page can say
 * how many cells it is about, and show them, before anything changes.
 */

/**
 * Where the values come from.
 *
 * - `column`: each row's own value in another column, as copying and pasting would carry it.
 * - `value`: one value for all, read as if typed.
 * - `series`: the first value as typed, then counted on: "1" to 2, 3; "BRK-009" to "BRK-010"; a date
 *   a day at a time. Text with no number in it repeats.
 * - `work`: whatever a function gives for the row, such as a formula's result; undefined for none.
 */
export type ColumnFillSource =
	| { readonly kind: "column"; readonly field: string }
	| { readonly kind: "value"; readonly text: string }
	| { readonly kind: "series"; readonly from: string }
	| { readonly kind: "work"; readonly work: (rowId: RowId) => CellValue | undefined }

export interface ColumnFillOptions {
	readonly schema: ModuleSchema
	readonly store: RowStore
	readonly settings: ValueSettings
	/** The column filled. */
	readonly field: string
	readonly source: ColumnFillSource
	/** The rows it is about, in the order a series counts them. */
	readonly rowIds: readonly RowId[]
	/** Leave the cells that hold something as they are. Off by default. */
	readonly onlyEmpty?: boolean
	/** Whether a cell may be written. All may by default. */
	readonly editable?: (rowId: RowId, field: string) => boolean
}

export interface ColumnFillPlan {
	/** What to write: `store.setCells(plan.writes, { origin: "fill" })` is one step to undo. */
	readonly writes: readonly CellWrite[]
	/** Cells left alone because they hold something, with `onlyEmpty`. */
	readonly kept: number
	/** Cells that hold the value already. */
	readonly same: number
	/** Cells that cannot be written. */
	readonly locked: number
	/** Rows the source has nothing for: an empty cell, or a formula with no result. Never emptied. */
	readonly nothing: readonly RowId[]
}

const NUMERIC: ReadonlySet<FieldType> = new Set(["integer", "decimal", "money", "quantity", "percent"])

export function planColumnFill(options: ColumnFillOptions): ColumnFillPlan {
	const { schema, store, settings, source } = options
	const field = schema.field(options.field)
	const rows: RowId[] = []
	let kept = 0
	let locked = 0

	for (const rowId of options.rowIds) {
		if (!store.has(rowId)) {
			continue
		}

		if (options.onlyEmpty && !isEmpty(store.get(rowId, field.key))) {
			kept++
		} else if (!field.editable || field.formula || options.editable?.(rowId, field.key) === false) {
			locked++
		} else {
			rows.push(rowId)
		}
	}

	const values = valuesFor(source, field, rows, options)
	const writes: CellWrite[] = []
	const nothing: RowId[] = []
	let same = 0

	rows.forEach((rowId, index) => {
		const value = values(rowId, index)

		if (value === undefined || isEmpty(value)) {
			nothing.push(rowId)
		} else if (sameValue(value, store.get(rowId, field.key))) {
			same++
		} else {
			writes.push({ rowId, field: field.key, value })
		}
	})

	return Object.freeze({
		writes: Object.freeze(writes),
		kept,
		same,
		locked,
		nothing: Object.freeze(nothing)
	})

	function valuesFor(
		from: ColumnFillSource,
		to: FieldSchema,
		targets: readonly RowId[],
		{ schema: all }: ColumnFillOptions
	): (rowId: RowId, index: number) => CellValue | undefined {
		switch (from.kind) {
			case "column": {
				const origin = all.field(from.field)

				return rowId => carry(origin, to, store.get(rowId, origin.key), settings)
			}
			case "value": {
				const value = readInput(to, from.text, settings).value

				return () => value
			}
			case "series": {
				const first = readInput(to, from.from, settings).value
				// One number alone would repeat, as a drag of it does; here it is asked to count.
				const rest = fillValues(to, [first], targets.length - 1, {
					mode: NUMERIC.has(to.type) ? "alternate" : "auto"
				})

				return (_, index) => (index === 0 ? first : rest[index - 1])
			}
			case "work":
				return rowId => from.work(rowId)
		}
	}
}

/** A value of one column as another holds it: the same in one of its kind, otherwise through its text. */
export function carry(from: FieldSchema, to: FieldSchema, value: CellValue, settings: ValueSettings): CellValue {
	if (value === null || from.key === to.key || (from.type === to.type && PLAIN.has(to.type))) {
		return value
	}

	return readInput(to, formatCell(from, value, settings), settings).value
}

/** The types whose values mean the same in every field of them: a record or an option does not. */
const PLAIN: ReadonlySet<FieldType> = new Set([...NUMERIC, "string", "date", "datetime", "bool"])

function isEmpty(value: CellValue): boolean {
	return value === null || value === "" || (Array.isArray(value) && value.length === 0)
}
