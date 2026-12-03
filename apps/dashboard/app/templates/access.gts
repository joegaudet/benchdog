import { LinkTo } from '@ember/routing'

<template>
  <div class="bd-page-header">
    <div>
      <h1>Access</h1>
      <p class="bd-subtitle">Roles, grants and decisions of your app (Benchdog Authz). Your server enforces them.</p>
    </div>
  </div>
  <nav class="bd-tabs" aria-label="Access">
    <LinkTo @route="access.users" data-testid="tab-users">Users</LinkTo>
    <LinkTo @route="access.roles" data-testid="tab-roles">Roles</LinkTo>
    <LinkTo @route="access.grants" data-testid="tab-grants">Grants</LinkTo>
    <LinkTo @route="access.explain" data-testid="tab-explain">Explain</LinkTo>
  </nav>
  {{outlet}}
</template>
