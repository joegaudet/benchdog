import EmberRouter from '@embroider/router'
import config from 'benchdog-dashboard/config/environment'

export default class Router extends EmberRouter {
  location = config.locationType
  rootURL = config.rootURL
}

Router.map(function () {
  this.route('flag', { path: '/flags/:key' })
  this.route('new-flag', { path: '/new' })
  this.route('segments')
  this.route('audience')
  this.route('audit')
  this.route('approvals')
  this.route('access', function () {
    this.route('users')
    this.route('roles')
    this.route('grants')
    this.route('explain')
  })
})
