import Component from '@glimmer/component'
import { tracked } from '@glimmer/tracking'
import { service } from '@ember/service'
import type RouterService from '@ember/routing/router-service'
import { Form } from '@ember-formwright/ember'
import { Alert } from '@ember-joinery/ember'
import type { CodeHostKind, ReleaseCodeRecord, SourceMapRelease } from '@benchdog-ts/core'

import DataGrid from '../components/data-grid.gts'
import ReleaseCode from '../components/release-code.gts'
import { SourceMapDraft, validateSourceMap } from '../observe.ts'
import type ApiService from '../services/api.ts'
import type SessionService from '../services/session.ts'
import { concat } from '@ember/helper'
import PageToolbar from '../components/page-toolbar.gts'

const files = (r: SourceMapRelease) => r.files.join(', ')
const uploaded = (r: SourceMapRelease) => r.uploadedAt
const releaseId = (r: SourceMapRelease) => r.release

interface Model {
  releases: SourceMapRelease[] | null
  code: { releases: ReleaseCodeRecord[]; codeHosts: Record<string, CodeHostKind> } | null
}

export default class ReleasesPage extends Component<{ Args: { model: Model } }> {
  @service declare api: ApiService
  @service declare session: SessionService
  @service declare router: RouterService
  @tracked error = ''
  @tracked model = new SourceMapDraft()

  /** `false` when the backend keeps no source maps. An empty list is still a store. */
  get hasStore() {
    return this.args.model.releases !== null
  }

  upload = async (m: SourceMapDraft) => {
    this.error = ''
    try {
      await this.api.putSourceMap(this.session.environment, m.release.trim(), m.file.trim(), m.map, m.reason)
      this.model = new SourceMapDraft()
      await this.router.refresh()
    } catch (e) {
      this.error = e instanceof Error ? e.message : String(e)
    }
  }

  <template>
    <PageToolbar @title="Releases" @sub={{concat "source maps and code links of each release in " this.session.environment}} />
    <p class="bd-muted bd-page-note">In CI, use benchdog sourcemaps upload. The issue pages show the original files, lines and names.</p>
    {{#if this.error}}
      <Alert @variant="destructive" data-test-error as |a|><a.Description>{{this.error}}</a.Description></Alert>
    {{/if}}
    {{#if this.hasStore}}
      {{#if @model.releases.length}}
        <section class="bd-card">
          <DataGrid @label="Releases" @rows={{@model.releases}} @rowId={{releaseId}} as |g|>
            <g.Column @id="release" @label="Release" @value={{releaseId}} @sortable={{true}} @minSize={{112}} @cellKind="cheap">
              <:cell as |c|><span class="bd-mono">{{c.text}}</span></:cell>
            </g.Column>
            <g.Column @id="files" @label="Files" @value={{files}} @sortable={{true}} @flex={{4}} @minSize={{240}} @cellKind="cheap">
              <:cell as |c|><span class="bd-mono">{{c.text}}</span></:cell>
            </g.Column>
            <g.Column @id="uploaded" @label="Uploaded" @value={{uploaded}} @sortable={{true}} @flex={{2}} @minSize={{208}} />
          </DataGrid>
        </section>
      {{else}}
        <p class="bd-muted" data-test-no-releases>No source maps yet.</p>
      {{/if}}
      <section class="bd-card bd-card-padded bd-narrow" aria-labelledby="bd-upload-map-title">
        <h2 id="bd-upload-map-title">Upload a source map</h2>
        <Form @model={{this.model}} @name="source-map" @validator={{validateSourceMap}} @onSubmit={{this.upload}} as |f|>
          <f.Field @for="release" @label="Release" @placeholder="1.4.2" @hint="The release that the RUM sends (service.version)." />
          <f.Field @for="file" @label="File" @placeholder="assets/app-3f9a2c1d.js" @hint="The path of the minified file on the site, with no host." />
          <f.Field @for="map" @control="textarea" @label="Source map" @hint="Paste the .js.map file." />
          <f.Field @for="reason" @label="Reason" />
          <f.Submit>Upload the source map</f.Submit>
        </Form>
      </section>
    {{else}}
      <Alert data-test-no-sourcemaps as |a|>
        <a.Title>This backend does not keep source maps</a.Title>
        <a.Description>Give createAdminApi a sourceMaps store (see the guide, Observe).</a.Description>
      </Alert>
    {{/if}}
    {{#if @model.code}}
      <ReleaseCode @code={{@model.code}} />
    {{/if}}
  </template>
}
