// Harnesses for the Authz components. They read the same in QUnit (`@harnessed-ts/ember`),
// Playwright and Jig. The classes use getters, not standard decorators, so that apps that
// compile legacy decorators can use them.
import { ComponentHarness, Harness, testId } from '@harnessed-ts/core'
import type { Query } from '@harnessed-ts/core'

/** Applies `@Harness({ host })` with no decorator syntax. It changes the class in place. */
function host(Class: abstract new (...args: never[]) => ComponentHarness, id: string): void {
  Harness({ host: testId(id) })(Class, {
    kind: 'class',
    name: Class.name,
    addInitializer: () => {},
    metadata: {},
  })
}

/** `<MemberList>`: the members of a tenant and their role pickers. */
export class MemberListHarness extends ComponentHarness {
  /** One row for each member: `Name (id)`. */
  get members(): Query {
    return this.elementBy(testId('member'))
  }
  /** The name of each member: `Name (id)`, or the id. */
  names(): Promise<string[]> {
    return this.elementBy(testId('member-name')).texts()
  }
  rolePicker(subject: string): Query {
    return this.elementBy(testId(`role-picker-${subject}`))
  }
  /** The role of the member, as the picker shows it. */
  roleOf(subject: string): Promise<string> {
    return this.rolePicker(subject).inputValue()
  }
  async setRole(subject: string, role: string): Promise<void> {
    await this.rolePicker(subject).selectOption(role)
  }
}
host(MemberListHarness, 'member-list')
