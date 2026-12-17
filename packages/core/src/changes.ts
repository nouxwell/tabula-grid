import { filterKeys } from "./filters.js"
import { Listeners } from "./listeners.js"
import {
	LOAD_ORIGIN,
	type CellWrite,
	type RowEntry,
	type RowId,
	type RowInit,
	type RowStore,
	type RowValues,
	type StoreChange
} from "./rows.js"
import type { FieldSchema, ModuleSchema } from "./schema.js"
import type { CellValue } from "./value.js"
import { isBlankRow } from "./validation.js"
import type { RowFilter } from "./view.js"
import { canonicalValue } from "./values/read.js"
import { VALUE_SETTINGS, type ValueSettings } from "./values/settings.js"

export interface SheetChangesOptions {
	readonly schema: ModuleSchema
	readonly store: RowStore
	/**
	 * The rows as they were loaded, to compare the sheet with: the backend's rows, say, when a draft
	 * is opened over them. Left out, the store as it is now.
	 */
	readonly baseline?: readonly RowInit[]
	/**
	 * The field that names a row in the baseline and in the sheet alike, such as its product: rows
	 * are matched by it. Left out, rows are matched by their ids, which the baseline must then carry.
	 */
	readonly key?: string
	readonly settings?: ValueSettings
}

/** A cell that holds other than it did when the sheet was loaded. */
export interface CellChange {
	readonly rowId: RowId
	readonly field: string
	readonly before: CellValue
	readonly after: CellValue
	/** The row was added since: every value in it is new. */
	readonly added: boolean
}

/**
 * What to write of a row, and nothing else of it: the cells that hold other than they did, and what
 * the user saw in them. Written so, what someone else changed beside them stays, and a backend can
 * tell whether a cell still holds what the user saw before it writes over it: see `patchClashes`.
 */
export interface RowPatch {
	readonly rowId: RowId
	/**
	 * The row is new, added since or typed into one that was blank: `values` is all it holds, its
	 * defaults too, and `was` is empty.
	 */
	readonly added: boolean
	readonly values: RowValues
	readonly was: RowValues
}

/** The origin of the change that puts cells back as they were. */
export const RESTORE_ORIGIN = "restore"
/** The origin of the change that brings in what others changed since the sheet was loaded. */
export const REFRESH_ORIGIN = "refresh"

/** A cell the user changed that someone else changed too since the sheet was loaded. */
export interface CellClash {
	readonly rowId: RowId
	readonly field: string
	/** What it held when the sheet was loaded. */
	readonly before: CellValue
	/** What the backend holds now. */
	readonly theirs: CellValue
	/** What the user put in the sheet. */
	readonly mine: CellValue
}

export interface SheetRefresh {
	/** Cells brought up to date: the user had not changed them. */
	readonly updated: number
	/** Cells both changed. They hold the user's value still. */
	readonly clashes: readonly CellClash[]
}

export interface RefreshOptions {
	/**
	 * Compare the clashing cells with what the backend holds now from here on, once the user was told
	 * of them. Left out, the next refresh finds them again.
	 */
	readonly settle?: boolean
}

export interface ChangeSummary {
	/** Rows with a change, the added ones among them. */
	readonly rows: number
	/** Cells holding other than they did. */
	readonly cells: number
	/** Rows the baseline did not have. */
	readonly added: number
	/** Rows of the baseline the sheet no longer has. */
	readonly missing: number
}

/**
 * What the user changed since the sheet was loaded: each cell that holds other than it did, and each
 * row added since. Only fields that are sent are followed; a column worked out from others, or one
 * shown for reference, moves with them and has no change of its own.
 *
 * Values are compared as the backend would read them: 12.5 and "12.50" are the same, a record is its
 * id, a multi-select's options count in any order. A row whose key changes is another row: an added
 * one, while the one it was goes missing. Taking a change back takes its mark away.
 */
export class SheetChanges {
	readonly schema: ModuleSchema
	readonly store: RowStore

	readonly #fields: readonly FieldSchema[]
	readonly #key: FieldSchema | null
	readonly #settings: ValueSettings
	readonly #listeners = new Listeners<SheetChanges>()
	readonly #stop: () => void
	/** Each baseline row's values by its key, as they were given: most are never compared. */
	readonly #baseline = new Map<string, Readonly<Record<string, CellValue | undefined>>>()
	/** The fields changed in each row; in a row added, every one with a value. */
	readonly #changed = new Map<RowId, ReadonlySet<string>>()
	readonly #added = new Set<RowId>()
	/** Each row's key now, and how many rows hold each key, for the baseline rows gone missing. */
	readonly #keys = new Map<RowId, string>()
	readonly #holding = new Map<string, number>()
	#version = 0

	constructor(options: SheetChangesOptions) {
		this.schema = options.schema
		this.store = options.store
		this.#settings = options.settings ?? VALUE_SETTINGS.tr
		this.#fields = options.schema.fields.filter(field => field.submit && field.formula === null)
		this.#key =
			options.key !== undefined && options.schema.has(options.key) ? options.schema.field(options.key) : null
		this.#takeBaseline(options.baseline)
		this.#stop = this.store.subscribe(change => this.#onChange(change))
	}

	/** Moves on every change of what is changed. */
	get version(): number {
		return this.#version
	}

	/** Whether the cell holds other than it did, or is in a row added since. */
	isChanged(rowId: RowId, field: string): boolean {
		return this.#changed.get(rowId)?.has(field) ?? false
	}

	/** Whether anything in the row changed, or the row was added. */
	hasChanges(rowId: RowId): boolean {
		return this.#changed.has(rowId)
	}

	/** Whether the baseline had no such row. */
	isAdded(rowId: RowId): boolean {
		return this.#added.has(rowId)
	}

	/** The rows with a change, in sheet order. */
	changedRows(): RowId[] {
		return this.store.rowIds().filter(rowId => this.#changed.has(rowId))
	}

	summary(): ChangeSummary {
		let cells = 0
		let missing = 0

		for (const fields of this.#changed.values()) {
			cells += fields.size
		}

		for (const key of this.#baseline.keys()) {
			if ((this.#holding.get(key) ?? 0) === 0) {
				missing++
			}
		}

		return { rows: this.#changed.size, cells, added: this.#added.size, missing }
	}

	/**
	 * What the cell held when the sheet was loaded, null for nothing. Undefined in a row added since,
	 * which held nothing at all.
	 */
	original(rowId: RowId, field: string): CellValue | undefined {
		const key = this.#keys.get(rowId)
		const base = key === undefined ? undefined : this.#baseline.get(key)

		return base && (base[field] ?? null)
	}

	/** Every cell that holds other than it did, by row as the rows stand, then by column. */
	cells(): CellChange[] {
		return this.store.rowIds().flatMap(rowId => {
			const changed = this.#changed.get(rowId)

			return changed
				? this.#fields
						.filter(field => changed.has(field.key))
						.map(field =>
							Object.freeze({
								rowId,
								field: field.key,
								before: this.original(rowId, field.key) ?? null,
								after: this.store.get(rowId, field.key),
								added: this.#added.has(rowId)
							})
						)
				: []
		})
	}

	/** What to send of the rows changed, or of those given, for a backend that writes only that. */
	patches(rowIds: Iterable<RowId> = this.changedRows()): RowPatch[] {
		return [...rowIds].flatMap(rowId => {
			const changed = this.#changed.get(rowId)

			if (!changed) {
				return []
			}

			const added = this.#added.has(rowId) || isBlankRow(this.schema, key => this.original(rowId, key) ?? null)
			const values: Record<string, CellValue> = {}
			const was: Record<string, CellValue> = {}

			for (const { key } of this.#fields) {
				const value = this.store.get(rowId, key)

				if (added ? value !== null && value !== "" : changed.has(key)) {
					values[key] = value

					if (!added) {
						was[key] = this.original(rowId, key) ?? null
					}
				}
			}

			return [Object.freeze({ rowId, added, values: Object.freeze(values), was: Object.freeze(was) })]
		})
	}

	/**
	 * Puts cells back as they were when the sheet was loaded, in one change: one Ctrl+Z brings the
	 * user's values again. A record put back brings what it fills with it. Cells that did not change,
	 * those of a row added since and those that cannot be typed into stay as they are. Null when there
	 * was nothing to put back.
	 */
	restore(cells: Iterable<{ readonly rowId: RowId; readonly field: string }>): StoreChange | null {
		const writes = new Map<string, CellWrite>()

		for (const { rowId, field: key } of cells) {
			if (!this.schema.has(key) || this.#added.has(rowId)) {
				continue
			}

			const field = this.schema.field(key)
			const keys = field.type === "lookup" ? [key, ...field.fills] : [key]

			for (const each of this.isChanged(rowId, key) && field.editable ? keys : []) {
				const value = this.original(rowId, each)

				if (value !== undefined && value !== this.store.get(rowId, each)) {
					writes.set(`${rowId}|${each}`, { rowId, field: each, value })
				}
			}
		}

		return writes.size === 0 ? null : this.store.setCells(writes.values(), { origin: RESTORE_ORIGIN })
	}

	/** Takes the sheet as it is now as what it is compared with, such as after its changes were sent. */
	reset(): void {
		this.#takeBaseline(undefined)
		this.#changedNow()
	}

	/**
	 * Takes these rows as they are now as what they are compared with, such as the ones an import took
	 * while the rest wait: those have no change any more, the others keep theirs. Given with the
	 * values that were sent, what the user changed since in those rows is still a change; a patch
	 * says so of its own cells, and the rest of its row stays as it was.
	 */
	accept(rows: Iterable<RowId | RowEntry | RowPatch>): void {
		for (const row of rows) {
			const rowId = typeof row === "string" ? row : row.rowId

			if (this.store.has(rowId)) {
				const key = this.#keyOf(rowId)
				const values = typeof row === "string" ? this.store.values(rowId) : row.values
				const kept = typeof row === "object" && "was" in row ? this.#baseline.get(key) : undefined

				this.#baseline.set(key, kept ? Object.freeze({ ...kept, ...values }) : values)
				this.#follow(rowId)
			}
		}

		this.#changedNow()
	}

	/**
	 * Puts more of the sheet's own rows under the others, such as the rest of a long list opened with
	 * its first page. They are compared with what they come with, so none of them is a change, and
	 * putting them in is no step to undo. A row the sheet has is passed over. Returns how many went in.
	 */
	load(rows: Iterable<RowEntry>): number {
		const fresh = [...rows].filter(row => !this.store.has(row.rowId))

		this.store.transact(
			() => {
				this.store.appendRows(fresh)

				// Before the store says so: the rows are followed as it does.
				for (const { rowId } of fresh) {
					const key = this.#keyOf(rowId)

					if (!this.#baseline.has(key)) {
						this.#baseline.set(key, this.store.values(rowId))
					}
				}
			},
			{ origin: LOAD_ORIGIN }
		)

		return fresh.length
	}

	/**
	 * Takes in the rows as the backend holds them now. A cell the user left alone gets its new value, in
	 * one change, and is no change of the user's; one the user changed keeps theirs, and when someone
	 * else changed it too, to something else, it is a clash for the user to settle. Rows the sheet
	 * does not have are passed over. A field filled by a lookup goes with it.
	 *
	 * The values are compared as the changes are, and a record must be one, as in the sheet: names are
	 * matched to their records before.
	 */
	refresh(rows: Iterable<RowEntry>, options: RefreshOptions = {}): SheetRefresh {
		const writes: CellWrite[] = []
		const clashes: CellClash[] = []
		const seen: RowId[] = []

		for (const { rowId, values } of rows) {
			const key = this.#keys.get(rowId)
			const base = key === undefined ? undefined : this.#baseline.get(key)

			if (key === undefined || base === undefined || !this.store.has(rowId)) {
				continue
			}

			const next: Record<string, CellValue | undefined> = { ...base }
			const taken = new Set<string>()

			for (const field of this.schema.fields) {
				if (field.formula || taken.has(field.key)) {
					continue
				}

				const before = base[field.key] ?? null
				const theirs = values[field.key] ?? null
				const mine = this.store.get(rowId, field.key)
				const fills = field.type === "lookup" ? field.fills : []

				if (this.#same(field, before, theirs)) {
					continue
				}

				if (this.#same(field, mine, before)) {
					writes.push({ rowId, field: field.key, value: theirs })
					next[field.key] = theirs
				} else if (this.#same(field, mine, theirs)) {
					next[field.key] = theirs
				} else {
					clashes.push(Object.freeze({ rowId, field: field.key, before, theirs, mine }))

					for (const each of [field.key, ...fills]) {
						taken.add(each)

						if (options.settle) {
							next[each] = values[each] ?? null
						}
					}
				}
			}

			this.#baseline.set(key, Object.freeze(next))
			seen.push(rowId)
		}

		if (writes.length > 0) {
			this.store.setCells(writes, { origin: REFRESH_ORIGIN })
		}

		for (const rowId of seen) {
			this.#follow(rowId)
		}

		this.#changedNow()

		return Object.freeze({ updated: writes.length, clashes: Object.freeze(clashes) })
	}

	/** The rows the sheet is compared with, to keep with it: `baseline` when it is made again. */
	baseline(): RowInit[] {
		return [...this.#baseline].map(([key, values]) =>
			Object.freeze(this.#key ? { values } : { rowId: key.slice("id:".length), values })
		)
	}

	/** Called after each change of what is changed. Returns the way to stop. */
	subscribe(listener: (changes: SheetChanges) => void): () => void {
		return this.#listeners.add(listener)
	}

	/** Stops following the store. */
	dispose(): void {
		this.#stop()
	}

	#takeBaseline(rows: readonly RowInit[] | undefined): void {
		this.#baseline.clear()
		this.#changed.clear()
		this.#added.clear()
		this.#keys.clear()
		this.#holding.clear()

		const entries = rows
			? rows.flatMap(row => {
					const values = row.values ?? {}
					const key = this.#key ? this.#compared(this.#key, values[this.#key.key]) : row.rowId

					return key === undefined ? [] : [[this.#key ? key : `id:${key}`, values] as const]
				})
			: this.store.rowIds().map(rowId => [this.#keyOf(rowId), this.store.values(rowId)] as const)

		for (const [key, values] of entries) {
			if (!this.#baseline.has(key)) {
				this.#baseline.set(key, values)
			}
		}

		for (const rowId of this.store.rowIds()) {
			this.#follow(rowId)
		}
	}

	#onChange(change: StoreChange): void {
		const touched = new Set<RowId>()

		for (const operation of change.operations) {
			if (operation.kind === "set") {
				touched.add(operation.rowId)
			} else if (operation.kind === "insert") {
				for (const row of operation.rows) {
					touched.add(row.rowId)
				}
			} else {
				for (const row of operation.rows) {
					this.#forget(row.rowId)
					touched.delete(row.rowId)
				}
			}
		}

		for (const rowId of touched) {
			if (this.store.has(rowId)) {
				this.#follow(rowId)
			}
		}

		this.#changedNow()
	}

	/** Compares the row with the baseline's row of its key. */
	#follow(rowId: RowId): void {
		const key = this.#keyOf(rowId)
		const was = this.#keys.get(rowId)

		if (was !== key) {
			if (was !== undefined) {
				this.#holding.set(was, (this.#holding.get(was) ?? 1) - 1)
			}

			this.#keys.set(rowId, key)
			this.#holding.set(key, (this.#holding.get(key) ?? 0) + 1)
		}

		const base = this.#baseline.get(key)
		const changed = new Set<string>()

		for (const field of this.#fields) {
			const now = this.store.get(rowId, field.key)
			const before = base?.[field.key] ?? null

			// The same value as it stands needs no reading: that is all but a few cells of a sheet.
			if (now !== before && this.#compared(field, now) !== this.#compared(field, before)) {
				changed.add(field.key)
			}
		}

		if (changed.size > 0) {
			this.#changed.set(rowId, changed)
		} else {
			this.#changed.delete(rowId)
		}

		if (base === undefined && changed.size > 0) {
			this.#added.add(rowId)
		} else {
			this.#added.delete(rowId)
		}
	}

	#forget(rowId: RowId): void {
		const key = this.#keys.get(rowId)

		if (key !== undefined) {
			this.#holding.set(key, (this.#holding.get(key) ?? 1) - 1)
			this.#keys.delete(rowId)
		}

		this.#changed.delete(rowId)
		this.#added.delete(rowId)
	}

	#keyOf(rowId: RowId): string {
		return this.#key ? this.#compared(this.#key, this.store.get(rowId, this.#key.key)) : `id:${rowId}`
	}

	#same(field: FieldSchema, one: CellValue, other: CellValue): boolean {
		return same(field, one, other, this.#settings)
	}

	#compared(field: FieldSchema, value: CellValue | undefined): string {
		return compared(field, value, this.#settings)
	}

	#changedNow(): void {
		this.#version++
		this.#listeners.emit(this)
	}
}

/** An empty cell as it is compared; an empty list of options is one too. */
const EMPTY = JSON.stringify([""])

/** A value as it is compared: what the backend would read it as, options in any order. */
function compared(field: FieldSchema, value: CellValue | undefined, settings: ValueSettings): string {
	if (value === undefined || value === null || value === "") {
		return EMPTY
	}

	const read = field.type === "lookup" ? value : canonicalValue(field, value, settings)

	return JSON.stringify(filterKeys(field, read).sort())
}

function same(field: FieldSchema, one: CellValue, other: CellValue, settings: ValueSettings): boolean {
	return one === other || compared(field, one, settings) === compared(field, other, settings)
}

/**
 * The cells of a patch that no longer hold what the user saw, nor what they put: someone else changed
 * them in between. For a backend to ask right before it writes, with the row as it holds it `now`. A
 * patch with any is not to be written; the sheet takes the row in with `refresh`, and the user chooses.
 *
 * A backend that runs no JavaScript compares each value in `was` with its own in the same way.
 */
export function patchClashes(
	schema: ModuleSchema,
	patch: RowPatch,
	now: RowValues,
	settings: ValueSettings = VALUE_SETTINGS.tr
): CellClash[] {
	const filled = new Set<string>()
	const clashes: CellClash[] = []

	for (const field of patch.added ? [] : schema.fields) {
		if (!Object.hasOwn(patch.values, field.key)) {
			continue
		}

		// What a record fills goes with the record: the user is asked of it once.
		if (field.type === "lookup") {
			field.fills.forEach(key => filled.add(key))
		}

		const before = patch.was[field.key] ?? null
		const theirs = now[field.key] ?? null
		const mine = patch.values[field.key] ?? null

		if (!same(field, before, theirs, settings) && !same(field, mine, theirs, settings)) {
			clashes.push(Object.freeze({ rowId: patch.rowId, field: field.key, before, theirs, mine }))
		}
	}

	return clashes.filter(clash => !filled.has(clash.field))
}

/** The rows with a change since the baseline, the added ones among them. */
export function rowsChanged(changes: SheetChanges): RowFilter {
	return rowId => changes.hasChanges(rowId)
}
