<script lang="ts">
	import ProfileUsersListPage from '$lib/components/profile/ProfileUsersListPage.svelte';

	let { data } = $props();
</script>

<ProfileUsersListPage
	title="Abonnements"
	profileUsername={data.profile.username}
	users={data.users}
	currentUserId={data.currentUserId}
	emptyIcon="action.search"
	emptyMessage="Aucun abonnement pour le moment."
/>
