import { LinkTo } from '@ember/routing'
import PageToolbar from '../components/page-toolbar.gts'

<template>
  <PageToolbar @title="Access" @sub="roles, grants and decisions of your app · your server enforces them" />
  <nav class="bd-tabs" aria-label="Access">
    <LinkTo @route="access.users" data-test-tab-users>Users</LinkTo>
    <LinkTo @route="access.roles" data-test-tab-roles>Roles</LinkTo>
    <LinkTo @route="access.grants" data-test-tab-grants>Grants</LinkTo>
    <LinkTo @route="access.explain" data-test-tab-explain>Explain</LinkTo>
  </nav>
  {{outlet}}
</template>
