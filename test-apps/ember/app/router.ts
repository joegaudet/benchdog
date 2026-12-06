import EmberRouter from '@embroider/router'
import config from 'test-app/config/environment'

export default class Router extends EmberRouter {
  location = config.locationType
  rootURL = config.rootURL
}

Router.map(function () {
  this.route('checkout')
  this.route('sign-in')
  this.route('forbidden')
  this.route('invoices', function () {
    this.route('show', { path: '/:invoice_id' })
  })
  this.route('orgs', { path: '/orgs/:org_id' })
  this.route('reports', { path: '/reports/:report_id' })
  this.route('billing')
})
