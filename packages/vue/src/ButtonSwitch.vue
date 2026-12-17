<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch, type PropType } from "vue"
import ClearableInput from "./ClearableInput.vue"
import { CHANGES_TEXT, type GridLocale } from "./messages.js"
import ToolMenu from "./ToolMenu.vue"

/**
 * Buttons of which one is pressed, such as which lines a list shows, in one line: as many as there is
 * room for, and the rest in a list under the last button, which says how many they are and is searched
 * when they are many. What marks the pressed one slides from the one before to it.
 */
export interface SwitchItem {
	readonly key: string
	readonly name: string
	/** How many it stands for, as written. */
	readonly count: string
	/** The column it is about, for a page or a test to find it by. */
	readonly column?: string
}

const props = defineProps({
	items: { type: Array as PropType<readonly SwitchItem[]>, required: true },
	active: { type: String, required: true },
	locale: { type: String as PropType<GridLocale>, default: "tr" }
})

const emit = defineEmits<{ choose: [key: string] }>()

/** Pixels between two buttons, and round all of them. */
const GAP = 2
/** The arrow of the button the rest are under, with its room. */
const ARROW = 18
/** With more than this in the list there is a box to search it. */
const SEARCHED = 8

const root = ref<HTMLElement | null>(null)
const pill = ref<HTMLElement | null>(null)
const ruler = ref<HTMLElement | null>(null)
/** How many of the items stand in the line. */
const fits = ref(Infinity)
const thumb = shallowRef<Readonly<Record<string, string>> | null>(null)
/** Not before it stood somewhere: it would slide in from the corner as the list opens. */
const slides = ref(false)
const query = ref("")
let sizes: ResizeObserver | null = null

const words = computed(() => CHANGES_TEXT[props.locale])
const labelOf = (item: SwitchItem): string => `${item.name} ${item.count}`
const moreLabel = (count: number): string => (words.value.moreColumns ?? "").replace("{n}", String(count))
const line = computed(() => props.items.slice(0, fits.value))
const rest = computed(() => props.items.slice(fits.value))
/** The pressed one, when it is among the rest: their button then says it. */
const within = computed(() => rest.value.find(item => item.key === props.active) ?? null)
const found = computed(() => {
	const asked = query.value.trim().toLocaleLowerCase(props.locale)

	return rest.value.filter(item => item.name.toLocaleLowerCase(props.locale).includes(asked))
})

/** As many from the start as leave room for the button of the rest, when they do not all fit. */
function fit(): void {
	const room = root.value?.clientWidth ?? 0
	const widths = [...(ruler.value?.children ?? [])].map(each => (each as HTMLElement).offsetWidth + GAP)
	const more = widths.pop() ?? 0

	if (room === 0 || widths.reduce((sum, width) => sum + width, GAP) <= room) {
		fits.value = Infinity

		return
	}

	const most = (last: number): number => {
		let used = GAP + last
		let count = 0

		while (count < widths.length - 1 && used + widths[count]! <= room) {
			used += widths[count]!
			count++
		}

		return Math.max(1, count)
	}
	const at = props.items.findIndex(item => item.key === props.active)
	const count = most(more)

	fits.value = at < count ? count : Math.min(count, most(Math.max(more, (widths[at] ?? 0) + ARROW)))
}

function mark(): void {
	const button = pill.value?.querySelector<HTMLElement>('[aria-pressed="true"], .is-within .tabula-tool-button')
	const around = pill.value?.getBoundingClientRect()
	const box = button?.getBoundingClientRect()

	thumb.value =
		box && around
			? {
					width: `${box.width}px`,
					height: `${box.height}px`,
					transform: `translate(${box.left - around.left}px, ${box.top - around.top}px)`
				}
			: null
}

async function measure(): Promise<void> {
	fit()
	await nextTick()
	mark()
}

onMounted(async () => {
	await measure()
	requestAnimationFrame(() => (slides.value = true))
	sizes = new ResizeObserver(() => void measure())
	sizes.observe(root.value!)
})
onBeforeUnmount(() => sizes?.disconnect())

watch(() => [props.active, props.items], measure, { flush: "post" })

function choose(key: string, close: () => void): void {
	emit("choose", key)
	close()
}
</script>

<template>
	<div ref="root" class="tabula-switch-room">
		<span ref="pill" class="tabula-switch" :class="{ 'is-sliding': slides }" role="group">
			<i v-if="thumb" class="tabula-switch-thumb" :style="thumb" aria-hidden="true" />
			<button
				v-for="item in line"
				:key="item.key"
				type="button"
				:data-column="item.column"
				:aria-pressed="item.key === active"
				@click="emit('choose', item.key)"
				v-text="labelOf(item)"
			/>
			<ToolMenu
				v-if="rest.length > 0"
				class="tabula-switch-more"
				:class="{ 'is-within': within }"
				:label="within ? labelOf(within) : moreLabel(rest.length)"
				panel
				@close="query = ''"
			>
				<span class="tabula-switch-name" v-text="within ? labelOf(within) : moreLabel(rest.length)" />
				<template #panel="{ close }">
					<ClearableInput
						v-if="rest.length > SEARCHED"
						v-model="query"
						type="search"
						class="tabula-switch-search"
						:placeholder="words.searchColumns"
						:aria-label="words.searchColumns"
						:locale="locale"
					/>
					<button
						v-for="item in found"
						:key="item.key"
						type="button"
						class="tabula-tool-item tabula-switch-item"
						:class="{ 'is-chosen': item.key === active }"
						:data-column="item.column"
						:aria-pressed="item.key === active"
						@click="choose(item.key, close)"
					>
						<span v-text="item.name" />
						<b v-text="item.count" />
					</button>
					<p v-if="found.length === 0" class="tabula-switch-none" role="status" v-text="words.noColumn" />
				</template>
			</ToolMenu>
		</span>
		<!--
			Every button once, out of sight, for its width; the last is the one the rest are under. They are
			buttons as well, so that whatever a page says of buttons is measured too.
		-->
		<span ref="ruler" class="tabula-switch tabula-switch-ruler" aria-hidden="true">
			<button v-for="item in items" :key="item.key" type="button" tabindex="-1" v-text="labelOf(item)" />
			<button type="button" tabindex="-1" class="is-more" v-text="moreLabel(items.length)" />
		</span>
	</div>
</template>

<style>
.tabula-switch-room {
	position: relative;
	flex: 1;
	min-width: 0;
	/* Not `hidden`, which focus could still scroll. */
	overflow: clip;
}

.tabula-switch {
	position: relative;
	display: inline-flex;
	gap: 2px;
	box-sizing: border-box;
	max-width: 100%;
	padding: 2px;
	border-radius: calc(var(--tabula-radius) + 2px);
	background: var(--tabula-hover-bg);
	vertical-align: top;
}

.tabula-switch-room .tabula-switch > button,
.tabula-switch .tabula-switch-more > .tabula-tool-button {
	position: relative;
	flex: none;
	box-sizing: border-box;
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
	transition: color 0.15s ease;
}

.tabula-switch .tabula-switch-more > .tabula-tool-button {
	gap: 5px;
	max-width: 100%;
	padding-right: 8px;
}

.tabula-switch-room .tabula-switch > button:hover,
.tabula-switch-room .tabula-switch > button[aria-pressed="true"],
.tabula-switch .tabula-switch-more > .tabula-tool-button:hover,
.tabula-switch .tabula-switch-more > .tabula-tool-button.is-open,
.tabula-switch .tabula-switch-more.is-within > .tabula-tool-button {
	background: transparent;
	color: var(--tabula-fg);
}

.tabula-switch > button[aria-pressed="true"],
.tabula-switch .tabula-switch-more.is-within > .tabula-tool-button,
.tabula-switch-ruler > button {
	font-weight: 600;
}

.tabula-switch > button:focus-visible {
	outline: 2px solid var(--tabula-accent);
	outline-offset: -1px;
}

.tabula-switch .tabula-tool-chevron {
	flex: none;
	width: 11px;
	height: 11px;
	fill: none;
	stroke: currentColor;
	stroke-linecap: round;
	stroke-linejoin: round;
	stroke-width: 2.5;
	transition: transform 0.15s ease;
}

.tabula-switch-name {
	overflow: hidden;
	text-overflow: ellipsis;
}

.tabula-switch-ruler {
	position: absolute;
	top: 0;
	left: 0;
	max-width: none;
	visibility: hidden;
	pointer-events: none;
}

.tabula-switch-room .tabula-switch-ruler > .is-more {
	padding-right: 26px;
}

.tabula-switch-search {
	box-sizing: border-box;
	width: 100%;
	height: 32px;
	margin-bottom: 4px;
	padding: 0 10px;
	border: 1px solid var(--tabula-head-line);
	border-radius: var(--tabula-radius);
	outline: none;
	background: var(--tabula-bg);
	color: var(--tabula-fg);
	font: inherit;
}

.tabula-switch-search:focus {
	border-color: var(--tabula-accent);
}

.tabula-switch-more .tabula-clearable {
	display: flex;
}

.tabula-switch-item {
	justify-content: space-between;
	gap: 24px;
	min-width: 200px;
}

.tabula-switch-item b {
	color: var(--tabula-muted);
	font-weight: 600;
	font-variant-numeric: tabular-nums;
}

.tabula-switch-item.is-chosen {
	background: var(--tabula-range-bg);
	color: var(--tabula-accent-text);
}

.tabula-switch-none {
	margin: 0;
	padding: 10px;
	color: var(--tabula-muted);
	text-align: center;
}

.tabula-switch-thumb {
	position: absolute;
	top: 0;
	left: 0;
	border-radius: var(--tabula-radius);
	background: var(--tabula-bg);
	box-shadow: 0 1px 2px rgb(0 0 0 / 14%);
}

.tabula-switch.is-sliding .tabula-switch-thumb {
	transition:
		transform 0.22s cubic-bezier(0.3, 0.7, 0.3, 1),
		width 0.22s cubic-bezier(0.3, 0.7, 0.3, 1);
}

@media (pointer: coarse) {
	.tabula-switch-room .tabula-switch > button,
	.tabula-switch .tabula-switch-more > .tabula-tool-button {
		height: 44px;
	}

	/* A phone zooms in on a field with smaller text than this. */
	.tabula-switch-search {
		height: 44px;
		font-size: 16px;
	}
}

@media (prefers-reduced-motion: reduce) {
	.tabula-switch button,
	.tabula-switch.is-sliding .tabula-switch-thumb {
		transition: none;
	}
}
</style>
