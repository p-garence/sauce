<script lang="ts">
	import ProfileUsersListPage from '#lib/components/profile/ProfileUsersListPage.svelte';
	import { t } from '#lib/i18n/index.ts';

	let { data } = $props();
</script>

<ProfileUsersListPage
	title={t('feed.profilePage.followingTitle')}
	profileUsername={data.profile.username}
	users={data.users}
	currentUserId={data.currentUserId}
	emptyIcon="action.search"
	emptyMessage={t('feed.profilePage.followingEmpty')}
/>
