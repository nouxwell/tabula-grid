import {
	applyFormulas,
	CellChecks,
	CellMarks,
	FormulaEngine,
	isBlankRow,
	LookupResolver,
	RowStore,
	RowView,
	rowsChanged,
	rowsWithIssues,
	SheetChanges,
	SheetIssues,
	SheetValidator,
	UndoHistory,
	withDefaults,
	type CheckAdapter,
	type ColumnFilters,
	type ColumnLayout,
	type ColumnSort,
	type FormulaFunction,
	type FormulaSheets,
	type LookupAdapters,
	type MarksData,
	type ModuleSchema,
	type RefreshOptions,
	type RowEntry,
	type RowId,
	type RowInit,
	type SheetRefresh,
	type ValueSettings
} from "@nouxwell/tabula-core"
import { markRaw, ref, shallowReactive, shallowRef, watch, type Ref, type ShallowRef } from "vue"

/**
 * A sheet put together: the rows, their checks, undo, what changed, the marks and the records looked
 * up, with the counts a page shows kept up for Vue. What `TabulaToolbar` and `TabulaWorkspace` take,
 * so that an application gives a schema and rows and draws a whole sheet. Each part is the core's own
 * and can be used on its own as well.
 */

export interface GridSheetOptions {
	readonly schema: ModuleSchema
	readonly settings: ValueSettings
	/** The rows as loaded, or as kept by `snapshot()`. Left out, the sheet starts with `blankRows`. */
	readonly rows?: readonly RowInit[]
	/** The rows as first loaded, when `rows` were changed since: what counts as a change is told by them. */
	readonly baseline?: readonly RowInit[]
	/** Empty rows to start with, when there are no `rows`. 50 by default. */
	readonly blankRows?: number
	/** How lookup fields reach their records. */
	readonly lookups?: LookupAdapters
	/** What only the backend can tell of a row as it is typed, such as a barcode in use. */
	readonly check?: CheckAdapter
	/** The application's own functions for the schema's formulas, by name: see `FormulaEngine`. */
	readonly functions?: Readonly<Record<string, FormulaFunction>>
	/** The other sheets that SHEET reads, in the schema's formulas and in one typed into a cell. */
	readonly sheets?: FormulaSheets
	readonly marks?: MarksData
	readonly columns?: ColumnLayout
	readonly columnWidths?: Readonly<Record<string, number>>
}

/** Which rows a sheet shows. */
export type ShownRows = "all" | "changed" | "issues"

export interface SheetCounts {
	/** Rows that hold anything. */
	rows: number
	/** Rows changed or added since the sheet was loaded, blank ones aside: what there is to send. */
	changed: number
	errors: number
	/** Rows with an error. */
	errorRows: number
	/** Rows with an error among the changed ones: what keeps the changes from being sent. */
	changedErrorRows: number
	/** Rows the backend is being asked about. */
	checking: number
}

/** What a sheet is made again from: plain data, for the browser's storage or a backend. */
export interface GridSheetSnapshot {
	readonly rows: readonly RowInit[]
	readonly baseline: readonly RowInit[]
	readonly marks: MarksData
	readonly columns: ColumnLayout
	readonly columnWidths: Readonly<Record<string, number>>
}

export interface GridSheet {
	readonly schema: ModuleSchema
	readonly settings: ValueSettings
	readonly store: RowStore
	/** The sheet's own checks, with what `issues.report` puts beside them. */
	readonly issues: SheetIssues
	/** Asks the `check` adapter about the rows changed; null without one. */
	readonly checks: CellChecks | null
	readonly history: UndoHistory
	readonly view: RowView
	readonly changes: SheetChanges
	readonly marks: CellMarks
	readonly lookups: LookupResolver | null
	/** Keeps the schema's formulas worked out; null when it has none. */
	readonly formulas: FormulaEngine | null
	readonly sheets: FormulaSheets | null
	readonly columns: ShallowRef<ColumnLayout>
	readonly columnWidths: ShallowRef<Readonly<Record<string, number>>>
	readonly filters: ShallowRef<ColumnFilters>
	readonly sort: ShallowRef<ColumnSort | null>
	/** Which rows are shown: those changed or with an issue as they are when it is set. */
	readonly shown: Ref<ShownRows>
	readonly counts: Readonly<SheetCounts>
	readonly canUndo: Ref<boolean>
	readonly canRedo: Ref<boolean>
	/**
	 * The rows to send, in order: those changed, or with `all` every row that holds anything. With
	 * `clean` those with an error are left behind, for the user to put right and send later.
	 */
	rowsToSend(all?: boolean, clean?: boolean): RowId[]
	snapshot(): GridSheetSnapshot
	/**
	 * Takes in the rows as the backend holds them now: see `SheetChanges.refresh`. Names are matched to
	 * their records first. What was brought in is no step of the user's, so when anything was, the
	 * steps before it can no longer be undone.
	 */
	refresh(rows: readonly RowEntry[], options?: RefreshOptions): Promise<SheetRefresh>
	/**
	 * Puts more of the sheet's own rows under the others, such as the rest of a long list opened with
	 * its first page: see `SheetChanges.load`. Names are matched to their records first. Meanwhile
	 * `arriving` on `TabulaWorkspace` says how far they have come and holds back what needs them all.
	 */
	load(rows: readonly RowEntry[]): Promise<void>
	/** Called after anything `snapshot()` holds changed. Returns the way to stop. */
	onChange(listener: () => void): () => void
	/** Counts now, rather than a moment after the last change. */
	recount(): void
	dispose(): void
}

/** Milliseconds after a change before the counts are taken again: a paste counts once. */
const COUNT_DELAY = 100

/** Rows put in at a time by `load()`: the page gets its turn between them, so typing goes on as they come. */
const LOAD_STEP = 250

export function createGridSheet(options: GridSheetOptions): GridSheet {
	const store = makeStore(options)

	return assemble(options, store, new SheetValidator(options.schema, store, options.settings))
}

function makeStore(options: GridSheetOptions): RowStore {
	const store = new RowStore({ rows: worked(options, options.rows ?? []) })

	if (!options.rows) {
		store.appendRows(withDefaults(options.schema, options.blankRows ?? 50))
	}

	return store
}

/** Rows with the schema's formulas worked out, so that what they give is no change of the user's. */
function worked({ schema, functions, sheets }: GridSheetOptions, rows: readonly RowInit[]): RowInit[] {
	return applyFormulas(schema, rows, functions, sheets)
}

function assemble(options: GridSheetOptions, store: RowStore, validator: SheetValidator): GridSheet {
	const { schema, settings, functions, sheets } = options
	// First, so that the rows hold what it works out before anything is compared with them.
	const formulas = schema.fields.some(field => field.formula !== null)
		? new FormulaEngine({ schema, store, ...(functions ? { functions } : {}), ...(sheets ? { sheets } : {}) })
		: null
	const issues = new SheetIssues(validator, store, schema)
	const checks = options.check ? new CellChecks({ store, issues, adapter: options.check }) : null
	const baseline = options.baseline ?? store.snapshot()
	const history = new UndoHistory(store)
	const view = new RowView(store)
	const marks = new CellMarks({ ...(options.marks ? { marks: options.marks } : {}), history })
	const changes = new SheetChanges({ schema, store, settings, baseline })
	const lookups = options.lookups ? new LookupResolver({ schema, store, adapters: options.lookups }) : null
	const columns = shallowRef<ColumnLayout>(options.columns ?? {})
	const columnWidths = shallowRef<Readonly<Record<string, number>>>(options.columnWidths ?? {})
	const filters = shallowRef<ColumnFilters>({})
	const sort = shallowRef<ColumnSort | null>(null)
	const shown = ref<ShownRows>("all")
	const canUndo = ref(false)
	const canRedo = ref(false)
	const counts = shallowReactive<SheetCounts>({
		rows: 0,
		changed: 0,
		errors: 0,
		errorRows: 0,
		changedErrorRows: 0,
		checking: 0
	})
	const listeners = new Set<() => void>()
	let timer: ReturnType<typeof setTimeout> | null = null
	let disposed = false

	const holds = (rowId: RowId): boolean => !isBlankRow(schema, key => store.get(rowId, key))
	const rowsToSend = (all = false, clean = false): RowId[] =>
		(all ? store.rowIds() : changes.changedRows()).filter(
			rowId => holds(rowId) && !(clean && issues.hasErrors(rowId))
		)

	function recount(): void {
		if (timer !== null) {
			clearTimeout(timer)
			timer = null
		}

		const changed = rowsToSend()
		const summary = issues.summary()

		Object.assign(counts, {
			rows: store.rowIds().filter(holds).length,
			changed: changed.length,
			errors: summary.errors,
			errorRows: store.rowIds().filter(rowId => issues.hasErrors(rowId)).length,
			changedErrorRows: changed.filter(rowId => issues.hasErrors(rowId)).length,
			checking: checks?.pending ?? 0
		} satisfies SheetCounts)
	}

	const countSoon = (): void => {
		timer ??= setTimeout(recount, COUNT_DELAY)
	}
	const changed = (): void => {
		for (const listener of listeners) {
			listener()
		}
	}
	const step = (): void => {
		canUndo.value = history.canUndo
		canRedo.value = history.canRedo
	}
	const stops = [
		store.subscribe(() => {
			countSoon()
			changed()
		}),
		issues.subscribe(countSoon),
		changes.subscribe(countSoon),
		...(checks ? [checks.subscribe(countSoon)] : []),
		history.subscribe(step),
		marks.subscribe(changed),
		watch([columns, columnWidths], changed),
		watch(shown, which => {
			if (which === "all") {
				view.clear("shown")
			} else {
				view.filter(which === "changed" ? rowsChanged(changes) : rowsWithIssues(issues), "shown")
			}
		})
	]

	recount()
	step()

	return markRaw({
		schema,
		settings,
		store,
		issues,
		checks,
		history,
		view,
		changes,
		marks,
		lookups,
		formulas,
		sheets: sheets ?? null,
		columns,
		columnWidths,
		filters,
		sort,
		shown,
		counts,
		canUndo,
		canRedo,
		rowsToSend,
		snapshot: () => ({
			rows: store.snapshot(),
			baseline: changes.baseline(),
			marks: marks.toJSON(store.rowIds()),
			columns: columns.value,
			columnWidths: columnWidths.value
		}),
		load: async (rows: readonly RowEntry[]) => {
			const matched = await matchedEntries(lookups, rows)

			for (let at = 0; at < matched.length && !disposed; at += LOAD_STEP) {
				changes.load(worked(options, matched.slice(at, at + LOAD_STEP)) as RowEntry[])
				await turn()
			}
		},
		refresh: async (rows: readonly RowEntry[], how?: RefreshOptions) => {
			const refreshed = changes.refresh(await matchedEntries(lookups, rows), how)

			if (refreshed.updated > 0) {
				history.clear()
			}

			recount()

			return refreshed
		},
		onChange: (listener: () => void) => {
			listeners.add(listener)

			return () => void listeners.delete(listener)
		},
		recount,
		dispose: () => {
			disposed = true

			if (timer !== null) {
				clearTimeout(timer)
			}

			listeners.clear()

			for (const stop of stops) {
				stop()
			}

			checks?.dispose()
			formulas?.dispose()
			lookups?.dispose()
			changes.dispose()
			view.dispose()
			history.dispose()
			issues.dispose()
		}
	})
}

/**
 * A sheet of rows that name their records, such as a file's: the names are matched to records first,
 * many at a time, and the sheet starts with the records in place, so that matching them is no change
 * of the user's. When the records cannot be reached the names stay, and the sheet marks them.
 *
 * The page gets its turn between the steps, so that making a large sheet does not hold it up.
 */
export async function openGridSheet(options: GridSheetOptions): Promise<GridSheet> {
	const matched = { ...options, ...(options.rows ? { rows: await matchedRows(options, options.rows) } : {}) }
	const store = makeStore(matched)

	await turn()

	const issues = new SheetValidator(options.schema, store, options.settings)

	await turn()

	return assemble(matched, store, issues)
}

function turn(): Promise<void> {
	return new Promise(resolve => setTimeout(resolve, 0))
}

/**
 * Rows with their names matched by the sheet's own lookups, which use an answer again for a minute:
 * a list coming page by page asks about each account once. When the records cannot be reached the
 * names stay.
 */
async function matchedEntries(lookups: LookupResolver | null, rows: readonly RowEntry[]): Promise<readonly RowEntry[]> {
	if (!lookups) {
		return rows
	}

	try {
		const matched = await lookups.matchRows(rows)

		return matched.map((row, index) => ({ rowId: rows[index]?.rowId ?? "", values: row.values ?? {} }) as RowEntry)
	} catch {
		return rows
	}
}

async function matchedRows(options: GridSheetOptions, rows: readonly RowInit[]): Promise<readonly RowInit[]> {
	if (!options.lookups?.resolve) {
		return rows
	}

	const resolver = new LookupResolver({ schema: options.schema, store: new RowStore(), adapters: options.lookups })

	try {
		return await resolver.matchRows(rows)
	} catch {
		return rows
	} finally {
		resolver.dispose()
	}
}
