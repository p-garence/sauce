<!--
  @component ActionMenu
  @domain ui
  @description Menu contextuel déroulant (3 points) avec actions dynamiques et icônes.
-->
<script lang="ts">
	import type { MenuAction } from '#lib/types/index.ts';
	import Icon from '#lib/components/ui/Icon.svelte';

	interface Props {
		actions: MenuAction[];
		direction?: 'auto' | 'up' | 'down';
		onActionSelected?: (action: MenuAction, direction: 'up' | 'down') => void;
	}

	let { actions, direction = 'auto', onActionSelected }: Props = $props();

	let isOpen = $state(false);
	let openUpwards = $state(false);
	let menuMaxHeight = $state<number | null>(null);
	let buttonRef = $state<HTMLButtonElement | null>(null);

	function toggleMenu(e: MouseEvent) {
		e.stopPropagation();
		e.preventDefault();
		if (!isOpen) {
			if (buttonRef) {
				const rect = buttonRef.getBoundingClientRect();
				const scrollParent = buttonRef.closest(
					'.messages-container, .scroll-container, [data-scroll-container]'
				);
				let spaceBelow = window.innerHeight - rect.bottom;
				let spaceAbove = rect.top;

				if (scrollParent) {
					const parentRect = scrollParent.getBoundingClientRect();
					spaceBelow = Math.min(spaceBelow, parentRect.bottom - rect.bottom);
					spaceAbove = Math.min(spaceAbove, rect.top - parentRect.top);
				}

				if (direction === 'up') {
					openUpwards = spaceAbove >= 120 || spaceAbove >= spaceBelow;
				} else if (direction === 'down') {
					openUpwards = false;
				} else {
					const estimatedMenuHeight = 180;
					openUpwards =
						spaceBelow < estimatedMenuHeight && spaceAbove > spaceBelow && spaceAbove >= 140;
				}

				const availableSpace = openUpwards ? spaceAbove : spaceBelow;
				menuMaxHeight = Math.floor(Math.max(100, availableSpace - 12));
			} else {
				openUpwards = direction === 'up';
				menuMaxHeight = null;
			}
		}
		isOpen = !isOpen;
	}

	function closeMenu() {
		isOpen = false;
	}

	function handleAction(e: MouseEvent, action: MenuAction) {
		e.stopPropagation();
		e.preventDefault();
		const effectiveDirection: 'up' | 'down' = openUpwards ? 'up' : 'down';
		closeMenu();
		onActionSelected?.(action, effectiveDirection);
		action.onClick();
	}
</script>

<div class="menu-wrapper">
	<button bind:this={buttonRef} class="btn-more" onclick={toggleMenu} aria-label="Plus d'options">
		<Icon name="action.menu" size={18} />
	</button>

	{#if isOpen}
		<!-- svelte-ignore a11y_click_events_have_key_events -->
		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<div class="menu-overlay" onclick={closeMenu}></div>

		<div
			class={['dropdown-menu', { up: openUpwards }]}
			style={menuMaxHeight ? `max-height: ${menuMaxHeight}px;` : ''}
		>
			{#each actions as action, i (i)}
				<button
					class="menu-item {action.variant === 'danger' ? 'danger' : ''}"
					onclick={(e) => handleAction(e, action)}
				>
					{action.label}
				</button>

				{#if action.dividerBelow}
					<hr class="menu-divider" />
				{/if}
			{/each}
		</div>
	{/if}
</div>

<style>
	.menu-wrapper {
		position: relative;
	}

	/* 👇 CORRECTION : Cercle parfait avec width/height fixes et flexbox */
	.btn-more {
		background: none;
		border: none;
		font-size: 1.2rem;
		color: var(--text-muted);
		cursor: pointer;
		width: 34px;
		height: 34px;
		border-radius: 50%;
		display: flex;
		align-items: center;
		justify-content: center;
		transition:
			background 0.2s,
			color 0.2s;
	}
	.btn-more:hover {
		background: var(--bg-hover);
		color: var(--text-heading);
	}

	.menu-overlay {
		position: fixed;
		top: 0;
		left: 0;
		right: 0;
		bottom: 0;
		z-index: calc(var(--z-dropdown) - 1);
	}

	.dropdown-menu {
		position: absolute;
		top: 100%;
		right: 0;
		margin-top: 4px;
		background: var(--bg-surface);
		border: 1px solid var(--border-subtle);
		border-radius: 8px;
		box-shadow: 0 4px 12px rgba(0, 0, 0, 0.1);
		min-width: 170px;
		overflow-y: auto;
		overflow-x: hidden;
		z-index: var(--z-dropdown);
		display: flex;
		flex-direction: column;
	}

	.dropdown-menu.up {
		top: auto;
		bottom: 100%;
		margin-top: 0;
		margin-bottom: 4px;
	}

	.menu-item {
		width: 100%;
		text-align: left;
		padding: 12px 16px;
		border: none;
		background: none;
		cursor: pointer;
		font-size: 0.95rem;
		display: flex;
		align-items: center;
		gap: 12px;
		color: var(--text-primary);
		transition: background 0.2s;
	}
	.menu-item:hover {
		background: var(--bg-page);
	}
	.menu-item.danger {
		color: var(--danger);
		font-weight: 500;
	}
	.menu-item.danger:hover {
		background: var(--danger-soft);
	}

	.menu-divider {
		border: none;
		border-top: 1px solid var(--border-subtle);
		margin: 0;
	}
</style>
