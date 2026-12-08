import Component from '@glimmer/component'
import type { TOC } from '@ember/component/template-only'
import { tracked } from '@glimmer/tracking'
import { hash } from '@ember/helper'
import { LinkTo } from '@ember/routing'
import { service } from '@ember/service'
import type RouterService from '@ember/routing/router-service'
import { Form } from '@ember-formwright/ember'
import { Alert } from '@ember-joinery/ember'
import type { CodeHostKind, ReleaseCodeRecord, SourceMapRelease } from '@benchdog-ts/core'

import DataGrid from '../components/data-grid.gts'
import ListInspector from '../components/list-inspector.gts'
import ReleaseCode from '../components/release-code.gts'
import { NEW } from '../controllers/releases.ts'
import type ReleasesController from '../controllers/releases.ts'
import { SourceMapDraft, validateSourceMap } from '../observe.ts'
import type ApiService from '../services/api.ts'
import type SessionService from '../services/session.ts'
import { concat } from '@ember/helper'
import PageToolbar from '../components/page-toolbar.gts'

const files = (r: SourceMapRelease) => r.files.join(', ')
const uploaded = (r: SourceMapRelease) => r.uploadedAt
const releaseId = (r: SourceMapRelease) => r.release
const ids = (releases: SourceMapRelease[] | null) => (releases ?? []).map(releaseId)
const find = (releases: SourceMapRelease[] | null, id: string) => releases?.find(r => r.release === id)
const eq = (a: unknown, b: unknown) => a === b
/** `selected` for the row of the release in the inspector. */
const toneOf = (selected: string) => (r: SourceMapRelease) => (r.release === selected ? 'selected' : undefined)

/** The upload form of the inspector: for a new release, or for the selected one. */
const UploadForm: TOC<{ Args: { draft: SourceMapDraft; onSubmit: (m: SourceMapDraft) => Promise<void> } }> = <template>
  <Form @model={{@draft}} @name="source-map" @validator={{validateSourceMap}} @onSubmit={{@onSubmit}} as |f|>
    <f.Field @for="release" @label="Release" @placeholder="1.4.2" @hint="The release that the RUM sends (service.version)." />
    <f.Field @for="file" @label="File" @placeholder="assets/app-3f9a2c1d.js" @hint="The path of the minified file on the site, with no host." />
    <f.Field @for="map" @control="textarea" @label="Source map" @hint="Paste the .js.map file." />
    <f.Field @for="reason" @label="Reason" />
    <f.Submit>Upload the source map</f.Submit>
  </Form>
</template>

interface Model {
  releases: SourceMapRelease[] | null
  code: { releases: ReleaseCodeRecord[]; codeHosts: Record<string, CodeHostKind> } | null
}

export default class ReleasesPage extends Component<{ Args: { model: Model; controller: ReleasesController } }> {
  @service declare api: ApiService
  @service declare session: SessionService
  @service declare router: RouterService
  @tracked error = ''
  /** One more after each upload, so the form starts empty again. */
  @tracked uploads = 0
  #draft: { key: string; draft: SourceMapDraft } | undefined

  /** The draft of the upload form: the selected release is in it. A new selection starts a new draft. */
  get draft() {
    const sel = this.args.controller.sel
    const key = `${sel} ${this.uploads}`
    if (this.#draft?.key !== key) {
      const draft = new SourceMapDraft()
      if (sel !== NEW) draft.release = sel
      this.#draft = { key, draft }
    }
    return this.#draft.draft
  }

  /** `false` when the backend keeps no source maps. An empty list is still a store. */
  get hasStore() {
    return this.args.model.releases !== null
  }

  upload = async (m: SourceMapDraft) => {
    this.error = ''
    try {
      await this.api.putSourceMap(this.session.environment, m.release.trim(), m.file.trim(), m.map, m.reason)
      this.uploads++
      this.args.controller.select(m.release.trim())
      await this.router.refresh()
    } catch (e) {
      this.error = e instanceof Error ? e.message : String(e)
    }
  }

  <template>
    <ListInspector
      @label="Release"
      @selected={{@controller.sel}}
      @ids={{ids @model.releases}}
      @onSelect={{@controller.select}}
      @onClose={{@controller.close}}
    >
      <:list>
        <PageToolbar @title="Releases" @sub={{concat "source maps and code links of each release in " this.session.environment}}>
          {{#if this.hasStore}}
            <LinkTo @route="releases" @query={{hash sel=NEW}} class="bd-button-link" data-test-upload-source-map>Upload a source map</LinkTo>
          {{/if}}
        </PageToolbar>
        <p class="bd-muted bd-page-note">In CI, use benchdog sourcemaps upload. The issue pages show the original files, lines and names.</p>
        {{#if this.hasStore}}
          {{#if @model.releases.length}}
            <section class="bd-card">
              <DataGrid
                @label="Releases"
                @rows={{@model.releases}}
                @rowId={{releaseId}}
                @onRowActivate={{@controller.select}}
                @rowTone={{toneOf @controller.sel}}
                as |g|
              >
                <g.Column @id="release" @label="Release" @value={{releaseId}} @sortable={{true}} @minSize={{112}}>
                  <:cell as |c|><LinkTo @route="releases" @query={{hash sel=c.data.release}} class="bd-mono">{{c.text}}</LinkTo></:cell>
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
        {{else}}
          <Alert data-test-no-sourcemaps as |a|>
            <a.Title>This backend does not keep source maps</a.Title>
            <a.Description>Give createAdminApi a sourceMaps store (see the guide, Observe).</a.Description>
          </Alert>
        {{/if}}
        {{#if @model.code}}
          <ReleaseCode @code={{@model.code}} />
        {{/if}}
      </:list>
      <:pane as |pane|>
        {{#if (eq @controller.sel NEW)}}
          <pane.Header><pane.Title>Upload a source map</pane.Title></pane.Header>
          <pane.Body class="bd-inspector-body">
            {{#if this.error}}
              <Alert @variant="destructive" data-test-error as |a|><a.Description>{{this.error}}</a.Description></Alert>
            {{/if}}
            <section aria-label="Upload a source map" data-test-source-map-form>
              <UploadForm @draft={{this.draft}} @onSubmit={{this.upload}} />
            </section>
          </pane.Body>
        {{else}}
          {{#let (find @model.releases @controller.sel) as |release|}}
            {{#if release}}
              <pane.Header><pane.Title>Release <span class="bd-mono">{{release.release}}</span></pane.Title></pane.Header>
              <pane.Body class="bd-inspector-body">
                <dl class="bd-kv">
                  <dt>Source maps</dt><dd class="bd-mono" data-test-release-files>{{files release}}</dd>
                  <dt>Uploaded</dt><dd>{{release.uploadedAt}}</dd>
                </dl>
                {{#if this.error}}
                  <Alert @variant="destructive" data-test-error as |a|><a.Description>{{this.error}}</a.Description></Alert>
                {{/if}}
                <section aria-labelledby="bd-upload-map-title" data-test-source-map-form>
                  <h3 id="bd-upload-map-title">Upload a source map</h3>
                  <UploadForm @draft={{this.draft}} @onSubmit={{this.upload}} />
                </section>
              </pane.Body>
            {{else}}
              <pane.Header><pane.Title>Release</pane.Title></pane.Header>
              <pane.Body><p class="bd-muted" data-test-no-selection>This release has no source maps.</p></pane.Body>
            {{/if}}
          {{/let}}
        {{/if}}
      </:pane>
    </ListInspector>
  </template>
}
