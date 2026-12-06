import Route from '@ember/routing/route'
import { requires } from '@benchdog-ts/ember/authz'

@requires({ action: 'read', kind: 'org', tenant: 'org_id' })
export default class OrgRoute extends Route {}
