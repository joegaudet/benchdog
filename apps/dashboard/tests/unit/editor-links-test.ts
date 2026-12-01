import { module, test } from 'qunit'

import { EDITORS, editorLink } from 'benchdog-dashboard/editor-links'

module('Unit | editor links', function () {
  test('builds a link for each editor', function (assert) {
    const links = Object.fromEntries(
      EDITORS.map(e => [e.id, editorLink(e.id, '/srv/app', 'app/checkout.ts', 12)]),
    )
    assert.deepEqual(links, {
      vscode: 'vscode://file/srv/app/app/checkout.ts:12',
      cursor: 'cursor://file/srv/app/app/checkout.ts:12',
      zed: 'zed://file/srv/app/app/checkout.ts:12',
      rubymine: 'x-mine://open?file=%2Fsrv%2Fapp%2Fapp%2Fcheckout.ts&line=12',
      webstorm: 'webstorm://open?file=%2Fsrv%2Fapp%2Fapp%2Fcheckout.ts&line=12',
      sublime: 'subl://open?url=file%3A%2F%2F%2Fsrv%2Fapp%2Fapp%2Fcheckout.ts&line=12',
    })
  })

  test('drops a slash at the end of the root', function (assert) {
    assert.strictEqual(editorLink('vscode', '/srv/app/', 'a.ts', 1), 'vscode://file/srv/app/a.ts:1')
  })

  test('encodes spaces and other characters', function (assert) {
    assert.strictEqual(
      editorLink('zed', '/Users/me/My Code', 'app/a#b.ts', 3),
      'zed://file/Users/me/My%20Code/app/a%23b.ts:3',
    )
    assert.strictEqual(
      editorLink('webstorm', '/Users/me/My Code', 'a&b.ts', 3),
      'webstorm://open?file=%2FUsers%2Fme%2FMy%20Code%2Fa%26b.ts&line=3',
    )
  })

  test('accepts a Windows root', function (assert) {
    assert.strictEqual(
      editorLink('vscode', 'C:\\code\\app', 'lib/a.ts', 7),
      'vscode://file/C:/code/app/lib/a.ts:7',
    )
  })
})
