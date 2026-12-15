<script lang="ts">
	import ProfileUsersListPage from '$lib/components/profile/ProfileUsersListPage.svelte';

	let { data } = $props();
</script>

<ProfileUsersListPage
	title="En commun"
	profileUsername={data.profile.username}
	users={data.users}
	currentUserId={data.currentUserId}
	emptyIcon="status.users"
	emptyMessage="Aucun ami en commun."
/>
