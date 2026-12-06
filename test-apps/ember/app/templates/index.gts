import { LinkTo } from '@ember/routing'
import { canVisit } from '@benchdog-ts/ember/authz'

<template>
  <main data-testid="home">
    <h1>Home</h1>
    <nav data-testid="app-nav">
      {{#if (canVisit "invoices.show" "i1")}}
        <LinkTo data-testid="link-i1" @route="invoices.show" @model="i1">Invoice i1</LinkTo>
      {{/if}}
      {{#if (canVisit "invoices.show" "i2")}}
        <LinkTo data-testid="link-i2" @route="invoices.show" @model="i2">Invoice i2</LinkTo>
      {{/if}}
      {{#if (canVisit "billing")}}
        <LinkTo data-testid="link-billing" @route="billing">Billing</LinkTo>
      {{/if}}
    </nav>
  </main>
</template>
