<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, shallowRef } from "vue"
import { fixedOrigin } from "./fixed.js"
import ScrollThumbs from "./ScrollThumbs.vue"

/**
 * A toolbar's button with a menu under it. The menu stands over everything, so a toolbar that scrolls
 * sideways or a dialog does not cut it off, and it is kept inside the window. Arrows move in it,
 * Escape closes it and gives the button the keyboard back.
 */
export interface ToolMenuItem {
	readonly key: string
	readonly label: string
	readonly kind?: "item" | "heading" | "line"
	/** A tick before it: what is chosen now. */
	readonly ticked?: boolean
	/** A small square of this colour before it. */
	readonly swatch?: string
	/** The keys that do the same, such as "Ctrl+H". */
	readonly shortcut?: string
	readonly disabled?: boolean
	readonly danger?: boolean
	/** The menu stays open after it, such as for a window it opens in its place. */
	readonly stay?: boolean
}

withDefaults(
	defineProps<{
		label: string
		items?: readonly ToolMenuItem[]
		disabled?: boolean
		/** Drawn in place of the items: the `panel` slot. */
		panel?: boolean
	}>(),
	{ items: () => [], disabled: false, panel: false }
)

const emit = defineEmits<{
	choose: [key: string]
	close: []
}>()

const button = ref<HTMLButtonElement | null>(null)
const menu = ref<HTMLElement | null>(null)
const place = shallowRef<{ readonly left: number; readonly top: number; readonly height: number } | null>(null)
let stop: (() => void) | null = null

function setPlace(): void {
	const box = button.value?.getBoundingClientRect()

	if (!box) {
		return
	}

	const origin = fixedOrigin(button.value?.parentElement)
	const width = menu.value?.offsetWidth ?? 0
	const left = Math.max(8, Math.min(box.left, window.innerWidth - width - 8))

	place.value = {
		left: left - origin.left,
		top: box.bottom + 4 - origin.top,
		height: Math.max(160, window.innerHeight - box.bottom - 16)
	}
}

async function open(): Promise<void> {
	setPlace()

	const press = (event: Event): void => {
		const target = event.target instanceof Node ? event.target : null

		if (!menu.value?.contains(target) && !button.value?.contains(target)) {
			close()
		}
	}
	// What the menu stands under moved: it would point at nothing.
	const moved = (event: Event): void => {
		if (!(event.target instanceof Node && menu.value?.contains(event.target))) {
			close()
		}
	}

	window.addEventListener("pointerdown", press, true)
	window.addEventListener("resize", moved)
	window.addEventListener("scroll", moved, true)
	stop = () => {
		window.removeEventListener("pointerdown", press, true)
		window.removeEventListener("resize", moved)
		window.removeEventListener("scroll", moved, true)
	}

	await nextTick()
	setPlace()
	await nextTick()
	focusables()[0]?.focus()
}

function close(refocus = false): void {
	if (!place.value) {
		return
	}

	stop?.()
	stop = null
	place.value = null
	emit("close")

	if (refocus) {
		button.value?.focus()
	}
}

function toggle(): void {
	if (place.value) {
		close()
	} else {
		void open()
	}
}

function focusables(): HTMLElement[] {
	return [...(menu.value?.querySelectorAll<HTMLElement>("button:not(:disabled), input:not(:disabled)") ?? [])]
}

function onKeydown(event: KeyboardEvent): void {
	const list = focusables()
	const at = list.indexOf(document.activeElement as HTMLElement)

	if (event.key === "Escape") {
		close(true)
	} else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
		list[(at + (event.key === "ArrowDown" ? 1 : -1) + list.length) % Math.max(1, list.length)]?.focus()
	} else {
		return
	}

	event.preventDefault()
	event.stopPropagation()
}

async function choose(item: ToolMenuItem): Promise<void> {
	emit("choose", item.key)

	if (!item.stay) {
		close()

		return
	}

	// What took the items' place, such as a field to type in, gets the keyboard.
	await nextTick()
	setPlace()
	focusables()[0]?.focus()
}

onBeforeUnmount(() => stop?.())

defineExpose({ close })
</script>

<template>
	<span class="tabula-tool">
		<button
			ref="button"
			type="button"
			class="tabula-tool-button has-menu"
			:class="{ 'is-open': place }"
			:aria-label="label"
			:title="label"
			aria-haspopup="menu"
			:aria-expanded="place !== null"
			:disabled="disabled"
			@click="toggle"
		>
			<slot />
			<svg class="tabula-tool-chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
		</button>
		<Transition name="tabula-tool-drop">
			<div
				v-if="place"
				class="tabula-tool-menu"
				:style="{ left: `${place.left}px`, top: `${place.top}px` }"
				:role="panel ? 'dialog' : 'menu'"
				:aria-label="label"
				@keydown="onKeydown"
			>
				<div ref="menu" class="tabula-tool-menu-list tabula-scroll" :style="{ maxHeight: `${place.height}px` }">
					<slot v-if="panel" name="panel" :close="close" />
					<template v-for="item in items" v-else :key="item.key">
						<span v-if="item.kind === 'line'" class="tabula-tool-line" role="separator" />
						<span v-else-if="item.kind === 'heading'" class="tabula-tool-heading" v-text="item.label" />
						<button
							v-else
							type="button"
							:role="item.ticked === undefined ? 'menuitem' : 'menuitemradio'"
							:aria-checked="item.ticked"
							class="tabula-tool-item"
							:class="{ 'is-danger': item.danger }"
							:data-key="item.key"
							:disabled="item.disabled"
							@click="choose(item)"
						>
							<span v-if="item.swatch" class="tabula-tool-swatch" :style="{ background: item.swatch }" />
							<span class="tabula-tool-item-label" v-text="item.label" />
							<span v-if="item.shortcut" class="tabula-tool-keys" v-text="item.shortcut" />
							<svg v-if="item.ticked" class="tabula-tool-tick" viewBox="0 0 24 24" aria-hidden="true">
								<path d="m5 12.5 4.5 4.5L19 7.5" />
							</svg>
						</button>
					</template>
				</div>
				<ScrollThumbs :target="menu" />
			</div>
		</Transition>
	</span>
</template>
