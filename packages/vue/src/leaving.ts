import { watch, type Ref, type WatchSource } from "vue"

/**
 * For a list whose lines fade where they stood as they leave, while the others close up under them:
 * a line on its way out is taken from the flow, and has to be told its place. The places are read
 * before the list changes, all at once; read one by one they would move as each line goes.
 */
export function useLeaving(
	list: Ref<HTMLElement | null>,
	line: string,
	shown: WatchSource
): { beforeLeave: (element: Element) => void } {
	let places = new Map<Element, number>()

	watch(shown, () => {
		places = new Map(
			[...(list.value?.querySelectorAll<HTMLElement>(line) ?? [])].map(each => [each, each.offsetTop])
		)
	})

	return {
		beforeLeave(element) {
			const leaving = element as HTMLElement

			leaving.style.top = `${places.get(leaving) ?? leaving.offsetTop}px`
		}
	}
}
