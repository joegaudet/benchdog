import { LinkTo } from '@ember/routing'

<template>
  <div class="bd-page-header">
    <div>
      <h1>Access</h1>
      <p class="bd-subtitle">Roles, grants and decisions of your app (Benchdog Authz). Your server enforces them.</p>
    </div>
  </div>
  <nav class="bd-tabs" aria-label="Access">
    <LinkTo @route="access.users" data-test-tab-users>Users</LinkTo>
    <LinkTo @route="access.roles" data-test-tab-roles>Roles</LinkTo>
    <LinkTo @route="access.grants" data-test-tab-grants>Grants</LinkTo>
    <LinkTo @route="access.explain" data-test-tab-explain>Explain</LinkTo>
  </nav>
  {{outlet}}
</template>
