import * as Tone from "tone";
import {
  Sequencer,
  type NoteLength,
  type SequenceObject,
} from "../synthesizer/sequencer";
import { Storage } from "../core/storage";
import { BeatMachine } from "../synthesizer/beat-machine";
import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  ElementRef,
  HostListener,
  Input,
  OnChanges,
  OnDestroy,
  OnInit,
  ViewChild,
} from "@angular/core";
import { NoteComponent } from "./Note.component";
import { CommonModule } from "@angular/common";
import { Synthesizer } from "../synthesizer/synthesizer";
import { TimelineStateService } from "../services/timeline-state.service";
import { TimelineInputService } from "../services/timeline-input.service";
import { TimelineSelectionService } from "../services/timeline-selection.service";
import { TimelineKeyboardService } from "../services/timeline-keyboard.service";
import { Observable } from "rxjs";

export const convertNoteLength = (n: NoteLength) => {
  switch (n) {
    case "1":
      return "1n";
    case "1/2":
      return "2n";
    case "1/4":
      return "4n";
    case "1/8":
      return "8n";
    case "1/16":
      return "16n";
    case "1/32":
      return "32n";
    case "1/64":
      return "64n";
  }
};

@Component({
  selector: "sy-timeline",
  standalone: true,
  imports: [CommonModule, NoteComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [
    TimelineStateService,
    TimelineInputService,
    TimelineSelectionService,
    TimelineKeyboardService,
  ],
  template: `
    <div *ngIf="sequencer != undefined" class="timeline-wrapper">
      <div
        class="timeline"
        #timeline
        [style.height.px]="wrapperHeight"
        (pointerdown)="onTimelineClick($event)"
        (dblclick)="onTimelineDblClick($event)"
      >
        <div *ngIf="timelineRect != undefined">
          <div class="timeline-ui">
            <div
              *ngIf="sequencer.isPlaying == true"
              class="current-line"
              [style.transform]="'translateX(' + currentLinePos + 'px)'"
            ></div>

            <!-- Grid lines with adaptive detail level based on pixel density -->
            @for (bar of barArray; track bar) {
              <!-- 16th notes (hidden if too crowded) -->
              @if (show16ths) {
                @for (sixteenth of sixteenthArray; track sixteenth) {
                  <div
                    class="grid-line grid-16th"
                    [style.left.px]="
                      barPositionArray[bar] + (sixteenth * barWidth) / 16
                    "
                  ></div>
                }
              }

              <!-- 8th notes (hidden if too crowded) -->
              @if (show8ths) {
                @for (eighth of eighthArray; track eighth) {
                  <div
                    class="grid-line grid-8th"
                    [style.left.px]="
                      barPositionArray[bar] + (eighth * barWidth) / 8
                    "
                  ></div>
                }
              }

              <!-- Quarter notes (always visible) -->
              @for (quarter of quarterNoteArray; track quarter) {
                <div
                  class="grid-line grid-quarter"
                  [style.left.px]="
                    barPositionArray[bar] + (quarter * barWidth) / 4
                  "
                ></div>
              }

              <!-- Bar boundary line -->
              <div
                class="grid-line grid-bar"
                [style.left.px]="barPositionArray[bar]"
              ></div>
            }

            <!-- Final bar line -->
            <div
              class="grid-line grid-bar"
              [style.right.px]="-1"
              [style.left]="'unset'"
            ></div>
          </div>

          <!-- Rectangular selection box overlay -->
          <div
            class="timeline-selection-overlay"
            *ngIf="(selectionBox$ | async) as box"
            [ngClass]="{ visible: box.visible }"
          >
            <div
              class="selection-rect"
              *ngIf="box.visible"
              [style.left.px]="Math.min(box.startX, box.currentX)"
              [style.top.px]="Math.min(box.startY, box.currentY)"
              [style.width.px]="Math.abs(box.currentX - box.startX)"
              [style.height.px]="Math.abs(box.currentY - box.startY)"
            ></div>
          </div>

          <!-- Selection count info -->
          <div class="selection-info" *ngIf="(selectedNoteIds$ | async) as selectedIds">
            <span *ngIf="selectedIds.size > 0">
              {{ selectedIds.size }} note(s) selected
            </span>
          </div>

          <!-- Timeline rows container -->
          <div class="timeline-rows">
            @for (row of rowArray; track row; let i = $index) {
              <div 
                class="timeline-row"
                [style.top.px]="(wrapperHeight / rows) * i"
                [style.height.px]="noteHeight"
                (dblclick)="onRowDblClick($event)"
              ></div>
            }
          </div>

          <div class="timeline-notes">
            @for (note of sequence; track note; let i = $index) {
              <sy-note
                [note]="note"
                (onDelete)="removeNote(note)"
                [sequencer]="sequencer"
                [timelineRect]="timelineRect"
                [yPos]="noteYArray[i]"
                [height]="noteHeight"
                [isSelected]="(selectedNoteIds$ | async)?.has(note.id)"
                [selectedCount]="(selectedNoteIds$ | async)?.size ?? 0"
                [isDragging]="isDragging$ | async"
              >
                <div class="drag-handle drag-start" data-handle="start"></div>

                <div class="drag-handle drag-end" data-handle="end"></div>
              </sy-note>
            }
          </div>
          </div>
          </div>
          </div>
          `,
  styles: `
    :host {
      display: block;
      width: 100%;
      height: auto;
    }

    .timeline {
      position: relative;

      width: 100%;
      height: 100px;
    }

    .timeline .timeline-notes,
    .timeline .timeline-ui {
      position: absolute;

      width: 100%;
      height: 100%;
    }

    /* Grid line hierarchy */
    .timeline .grid-line {
      z-index: 1;
      position: absolute;
      top: 0px;
      height: 100%;
      background-color: var(--c-bl);
    }

    /* 16th notes - thinnest, most subtle */
    .timeline .grid-16th {
      width: 0.5px;
      opacity: 0.7;
    }

    /* 8th notes - medium */
    .timeline .grid-8th {
      width: 0.75px;
      opacity: 0.8;
    }

    /* Quarter notes - prominent */
    .timeline .grid-quarter {
      width: 1px;
      opacity: 0.9;
    }

    /* Bar boundaries - thickest, most visible */
    .timeline .grid-bar {
      width: 2px;
      opacity: 1;
    }

    .timeline .current-line {
      z-index: 1000;
      position: absolute;
      left: 1px;
      top: 0px;
      height: 100%;
      width: 2px;
      opacity: 1;

      background-color: #fff;
    }

    /* Rectangular selection box */
    .timeline-selection-overlay {
      position: absolute;
      top: 0;
      left: 0;
      width: 100%;
      height: 100%;
      pointer-events: none;
      z-index: 100;
    }

    .selection-rect {
      position: absolute;
      border: 2px dashed var(--c-hl);
      background: rgba(0, 255, 0, 0.1);
      box-shadow: 0 0 8px rgba(0, 255, 0, 0.3);
    }

    /* Selection count info */
    .selection-info {
      position: absolute;
      top: 10px;
      right: 10px;
      padding: 5px 10px;
      background: rgba(0, 255, 0, 0.1);
      border: 1px solid var(--c-hl);
      border-radius: 4px;
      font-size: 12px;
      color: var(--c-hl);
      z-index: 101;
    }
    /* Timeline rows for double-click note creation */
    .timeline .timeline-rows {
      position: absolute;
      top: 0;
      left: 0;
      width: 100%;
      height: 100%;
      pointer-events: auto;
      z-index: 2;
    }

    .timeline .timeline-row {
      position: absolute;
      width: 100%;
      border-bottom: 1px solid rgba(255, 255, 255, 0.1);
      cursor: cell;
    }

    .timeline .timeline-row:hover {
      background-color: rgba(255, 255, 255, 0.05);
    }
  `,
  host: {
    "(document:pointermove)": "onDocumentPointerMove($event)",
    "(document:pointerup)": "onDocumentPointerUp($event)",
    "(document:pointercancel)": "onDocumentPointerCancel($event)",
  },
})
export class TimelineComponent implements OnInit, OnChanges, OnDestroy {
  /** Instance of the Sequencer */
  @Input("sequencer") sequencer: Sequencer;

  @Input("sequence")
  get sequence(): SequenceObject[] {
    return this._sequence;
  }
  set sequence(s: SequenceObject[]) {
    this._sequence = s;

    this.update();
  }
  private _sequence: SequenceObject[];

  noteYArray: number[] = [];
  /** Automatic visual lane for each note. Lanes indicate overlap only, never pitch. */
  private noteLaneById = new Map<number, number>();

  @Input("bars")
  get bars(): number {
    return this._bars;
  }
  set bars(b: number) {
    this._bars = b;

    this.update();
  }
  private _bars: number = 1;

  /**
   * Grid quantization in bar units
   * Set to null to disable quantization
   * Common values: 0.0625 (1/16), 0.125 (1/8), 0.25 (1/4)
   */
  private gridQuantize: number | null = null; // null = no snapping

  barWidth: number = 0;
  barPositionArray: number[] = [];
  barArray: number[] = [];
  rowArray: number[] = [];

  /** Quarter notes per bar (4/4 time) */
  quarterNoteArray: number[] = [0, 1, 2, 3];

  /** Eighth notes per bar (8 total) */
  eighthArray: number[] = [0, 1, 2, 3, 4, 5, 6, 7];

  /** 16th notes per bar (16 total) */
  sixteenthArray: number[] = Array.from({ length: 16 }, (_, i) => i);

  /** Whether to show 8th notes (adaptive based on pixel density) */
  show8ths: boolean = true;

  /** Whether to show 16th notes (adaptive based on pixel density) */
  show16ths: boolean = true;

  /** Height of a single note */
  noteHeight: number = 100;

  /** Height of the html wrapper of the timeline. */
  wrapperHeight: number = 100;

  /** Counts how many rows of notes are in the timeline  */
  rows: number = 1;

  /** HTML Timline line x position */
  currentLinePos = 0;

  /** Position tracking interval (60 FPS) */
  private positionUpdateInterval: ReturnType<typeof setInterval> | null = null;

  /** Timeline HTML element ref */
  @ViewChild("timeline")
  private _timeline: ElementRef<HTMLElement>;
  /** Timeline HTML element ref */
  get timeline(): HTMLElement {
    if (this._timeline == null) return null;

    this.timelineRect = this._timeline.nativeElement.getBoundingClientRect();

    return this._timeline.nativeElement;
  }

  /** Timeline's client rect object */
  timelineRect: DOMRect;

  /** Track whether we ever entered actual drag mode (movement > 3px) */
  private dragWasActivated = false;
  /** Track the note ID that was clicked on pointerdown (for opening controls on pure click) */
  private clickedNoteIdOnPointerDown: number | null = null;
  /** Cached timeline rect during drag to prevent recalculation */
  private cachedTimelineRect: DOMRect | null = null;

  // Observable streams from services
  selectedNoteIds$: Observable<Set<number>>;
  isDragging$: Observable<boolean>;
  selectionBox$: Observable<any>;
  readonly Math = Math;

  constructor(
    public cdr: ChangeDetectorRef,
    private timelineState: TimelineStateService,
    private inputService: TimelineInputService,
    private selectionService: TimelineSelectionService,
    private keyboardService: TimelineKeyboardService,
  ) {
    // Initialize observables
    this.selectedNoteIds$ = this.timelineState.selectedNoteIds$;
    this.isDragging$ = this.inputService.isDragging$;
    this.selectionBox$ = this.selectionService.selectionBox$;
  }

  @HostListener("window:resize")
  onResize(): void {
    this.update();
  }

  @HostListener('document:keydown', ['$event'])
  onKeyDown(event: KeyboardEvent) {
    this.keyboardService.handleKeyDown(event);
  }

  ngOnInit() {
    // Register keyboard callbacks
    this.keyboardService.registerCallbacks({
      onCopy: () => this.onCopyFeedback(),
      onDelete: () => this.onDeleteFeedback(),
      onPaste: () => this.onPasteFeedback(),
    });
  }

  ngAfterViewInit() {
    this.onResizeTimeline();

    if (this.sequencer == undefined) return;

    // Configure services
    this.timelineState.setSequencer(this.sequencer);
    this.inputService.setSequencer(this.sequencer);

    if (this.timelineRect) {
      this.selectionService.setTimelineElement(this.timeline);
    }

    // Initialize BeatMachine
    BeatMachine.initialize();

    // Start polling transport position for smooth current-line animation
    this.startPositionTracking();

    this.update();

    this.cdr.markForCheck();
  }

  /**
   * Poll transport position 60x per second for smooth timeline animation
   * Apply negative latency offset to sync visual with audio playback
   */
  private startPositionTracking() {
    // Latency compensation in seconds - Tone.js schedules audio slightly ahead of transport position
    const AUDIO_LATENCY_MS = 50;
    const AUDIO_LATENCY_SECONDS = AUDIO_LATENCY_MS / 1000;

    this.positionUpdateInterval = setInterval(() => {
      // Ensure timelineRect is always fresh
      if (!this.timelineRect) {
        this.timelineRect =
          this._timeline?.nativeElement.getBoundingClientRect();
      }

      if (!this.timelineRect) return;

      if (this.sequencer?.isPlaying) {
        // Get current transport position in seconds (convert from Tone.Time)
        const transportPos = Tone.getTransport().position;
        const transportTimeSeconds =
          typeof transportPos === "number"
            ? transportPos
            : Tone.Time(transportPos).toSeconds();

        // Apply latency compensation (subtract to delay visual slightly)
        const compensatedTimeSeconds =
          transportTimeSeconds - AUDIO_LATENCY_SECONDS;

        // Get bar duration in seconds
        const barDurationSeconds = Tone.Time(this._bars + "b").toSeconds();

        // Wrap position to loop within bar range (handles looping sequencers)
        const wrappedTimeSeconds = compensatedTimeSeconds % barDurationSeconds;

        // Convert seconds to pixels
        const timelineWidthPixels = this.timelineRect.width;
        const pixelPos =
          (wrappedTimeSeconds / barDurationSeconds) * timelineWidthPixels;

        this.currentLinePos = Math.max(
          0,
          Math.min(pixelPos, timelineWidthPixels),
        );
      } else {
        // Not playing - reset position
        this.currentLinePos = 0;
      }

      // Minimal change detection
      this.cdr.markForCheck();
    }, 16); // ~60 FPS
  }

  getBarArray() {
    this.barArray.length = 0;

    for (let i = 0; i < this.bars; i++) this.barArray.push(i);

    return this.barArray;
  }

  getBarPositionArray() {
    this.barPositionArray.length = 0;

    for (let i = 0; i < this.bars; i++)
      this.barPositionArray.push(this.getBarLeftPosition(i));

    return this.barPositionArray;
  }

  ngOnChanges() {
    this.update();
  }

  ngOnDestroy() {
    if (this.positionUpdateInterval !== null) {
      clearInterval(this.positionUpdateInterval);
    }
  }

  update() {
    this.onResizeTimeline();
    this.updateRows();
    this.updateWrapperHeight();
    this.updateNoteHeight();
    this.updateNoteYArray();
    this.updateRowArray();

    if (this.timeline && this.timelineRect) {
      this.barWidth = this.getBarWidth();
      this.barArray = this.getBarArray();
      this.barPositionArray = this.getBarPositionArray();
      this.updateGridVisibility();
    }
  }

  /** DblClick Timeline event */
  onTimelineDblClick(e: MouseEvent) {
    this.timelineRect = this.timeline.getBoundingClientRect();

    const width = this.timelineRect.width;
    const posX = e.clientX - this.timelineRect.left;

    let xInPercent = posX / width;

    let time = Math.round(this.bars * xInPercent * 1000) / 1000;

    this.addNote(time);
  }

  /** Route pointer input to note move, resize, or empty-space selection. */
  onTimelineClick(event: PointerEvent): void {
    event.stopPropagation();
    this.dragWasActivated = false;
    this.clickedNoteIdOnPointerDown = null;

    const target = event.target as HTMLElement;
    const noteElement = target.closest<HTMLElement>(".note");
    const control = target.closest(".note-controls");
    const handle = target.closest<HTMLElement>(".drag-handle");

    if (control) return;

    this.onResizeTimeline();
    this.cachedTimelineRect = this.timelineRect;

    if (noteElement && handle) {
      const noteId = Number(noteElement.dataset["noteId"]);
      const edge: 0 | 1 = handle.dataset["handle"] === "start" ? 0 : 1;
      const selectedIds = this.timelineState.getSelectedNoteIds();

      if (selectedIds.includes(noteId) && selectedIds.length > 1) {
        this.inputService.startResizeMultiple(selectedIds, edge, event);
      } else {
        this.inputService.startResize(noteId, edge, event);
      }
      return;
    }

    if (noteElement) {
      const noteId = Number(noteElement.dataset["noteId"]);
      this.clickedNoteIdOnPointerDown = noteId;

      if (event.ctrlKey || event.metaKey) {
        this.timelineState.toggleSelectNote(noteId);
        this.clickedNoteIdOnPointerDown = null;
      } else if (event.shiftKey) {
        this.timelineState.selectNote(noteId, false);
        this.clickedNoteIdOnPointerDown = null;
      }

      const selectedIds = this.timelineState.getSelectedNoteIds();
      const noteIdsToDrag = selectedIds.includes(noteId) ? selectedIds : [noteId];
      this.inputService.startDragMultiple(noteIdsToDrag, event);
      return;
    }

    if (!event.ctrlKey && !event.metaKey && !event.shiftKey) {
      this.timelineState.clearSelection();
    }
    this.selectionService.startDragSelection(event);
  }

  /** Refresh timeline geometry and keep drag calculations in sync. */
  onResizeTimeline(): void {
    const element = this._timeline?.nativeElement;
    if (!element) return;

    this.timelineRect = element.getBoundingClientRect();
    this.inputService.setConfig(this._bars, this.gridQuantize, this.timelineRect);
  }

  /** Add new note to sequencer */
  addNote(time: Tone.Unit.Time, note: Tone.Unit.Frequency = Synthesizer.lastNotePlayed ?? "F3") {
    this.sequencer.addNote(
      note,
      time,
      convertNoteLength(this.sequencer.noteLength),
      1,
    );

    this.update();

    this.saveUndo();
  }

  /** DblClick Note Event  */
  removeNote(note: SequenceObject) {
    const activeDrag = this.inputService.getDragState();
    if (activeDrag.active && activeDrag.type?.includes("resize"))
      return;

    this.sequencer.removeNote(note.id);

    this.update();

    this.saveUndo();
  }

  updateNoteYArray() {
    this.noteYArray.length = 0;

    for (const n of this.sequence ?? []) {
      this.noteYArray.push(this.getNoteY(n));
    }
  }

  getBarWidth() {
    return this.timelineRect.width / this.bars;
  }

  /**
   * Determine which grid lines to show based on pixel density
   * Prevents crowding when zoomed out
   */
  updateGridVisibility() {
    const MIN_PIXEL_SPACING = 8; // Minimum pixels between grid lines

    // Calculate pixel width per subdivision
    const pixelsPerQuarter = this.barWidth / 4;
    const pixelsPerEighth = this.barWidth / 8;
    const pixelsPerSixteenth = this.barWidth / 16;

    // Show 8th notes if they're spaced at least MIN_PIXEL_SPACING pixels apart
    this.show8ths = pixelsPerEighth >= MIN_PIXEL_SPACING;

    // Show 16th notes if they're spaced at least MIN_PIXEL_SPACING pixels apart
    this.show16ths = pixelsPerSixteenth >= MIN_PIXEL_SPACING;
  }

  getBarLeftPosition(bar: number) {
    return (this.timelineRect.width / this.bars) * bar - 1;
  }

  /**
     * Handle pointer move for both note dragging and resizing
     */
  onDocumentPointerMove(e: PointerEvent) {
    e.stopPropagation();

    const dragState = this.inputService.getDragState();

    // Check if drag was initiated but movement threshold not met yet
    if (dragState.active && !this.inputService.isCurrentlyDragging()) {
      // Calculate movement distance
      const deltaX = e.clientX - dragState.startClientX;
      const distance = Math.abs(deltaX);
      
      // If movement exceeds threshold (3px), activate actual dragging
      if (distance > 3) {
        this.inputService.setDragging(true);
        this.dragWasActivated = true;
        // Clear selection if dragging an unselected note
        // This prevents previously selected notes from staying selected when dragging a different note
        const draggedNoteIds = dragState.noteIds || [];
        const currentSelection = this.timelineState.getSelectedNoteIds();
        const isAnyDraggedNoteSelected = draggedNoteIds.some(id => currentSelection.includes(id));
        
        if (!isAnyDraggedNoteSelected && draggedNoteIds.length > 0) {
          this.timelineState.clearSelection();
        }
        
        this.cdr.markForCheck();
      } else {
        // Movement below threshold, don't update DOM yet
        return;
      }
    }

    // Note moves and edge resizes share the input service preview path.
    if (this.inputService.isCurrentlyDragging()) {
      document.body.style.cssText = 'cursor: grabbing !important;';
      
      // Use cached rect during drag to prevent recalculation
      const rect = this.cachedTimelineRect || this.timelineRect;
      
      const update = this.inputService.updateDrag(e);
      
      // Apply DOM updates for smooth visual feedback during drag
      if (update.isValid && rect) {
        for (const [noteId, position] of update.positions) {
          const noteElement = this._timeline?.nativeElement?.querySelector(
            `[data-note-id="${noteId}"]`
          ) as HTMLElement;
          
          if (noteElement) {
            const noteX = (position.time / this._bars) * rect.width;
            const noteWidth = (position.length / this._bars) * rect.width;
            
            noteElement.style.left = noteX + 'px';
            noteElement.style.width = noteWidth + 'px';
            
          }
        }
      }
    }

    if (this.selectionService.isCurrentlyDragSelecting()) {
      this.selectionService.updateDragSelection(e);
    }
  }

  /** Finish a note gesture or rectangular selection. */
  onDocumentPointerUp(event: PointerEvent): void {
    event.stopPropagation();

    const activeDrag = this.inputService.getDragState();
    const wasResize = activeDrag.active && activeDrag.type?.includes("resize");
    const commit = activeDrag.active
      ? this.inputService.endDrag(event)
      : { success: false, updatedNotes: new Map<number, { time: number; length: number }>() };

    this.restoreNoteGeometry(activeDrag.noteIds ?? []);
    this.cachedTimelineRect = null;

    if (commit.success) {
      this.update();
      this.saveUndo();
    }

    if (wasResize) {
      document.body.style.cursor = "default";
      this.dragWasActivated = false;
      this.cdr.markForCheck();
      return;
    }

    const selectedIds = this.selectionService.endDragSelection(event);
    if (selectedIds.length > 0) {
      this.timelineState.selectNotes(selectedIds);
    } else {
      const noteElement = (event.target as HTMLElement).closest<HTMLElement>(".note");
      const wasPureClick = !this.dragWasActivated && this.clickedNoteIdOnPointerDown !== null;
      const noteId = Number(noteElement?.dataset["noteId"]);

      if (wasPureClick && noteElement && noteId === this.clickedNoteIdOnPointerDown) {
        if (!this.timelineState.isNoteSelected(noteId)) {
          this.timelineState.selectNote(noteId, true);
        }
      }
    }

    this.clickedNoteIdOnPointerDown = null;
    this.dragWasActivated = false;
    document.body.style.cursor = "default";
    this.cdr.markForCheck();
  }

  /**
   * Keyboard action callbacks
   */
  private onCopyFeedback(): void {
    const count = this.timelineState.getSelectedCount();
    console.log(`Copied ${count} note(s)`);
  }

  private onPasteFeedback(): void {
    // Paste at next bar from current sequencer time
    const currentTime = this.sequencer.isPlaying
      ? (Tone.getTransport().position as number)
      : 0;

    const newNotes = this.timelineState.pasteAtNextBar(currentTime);
    if (newNotes.length > 0) {
      // Add pasted notes; visual lanes are assigned from overlap after insertion.
      const newNoteIds: number[] = [];
      for (const note of newNotes) {
        const createdNote = this.sequencer.addNote(note.note, note.time, note.length, note.velocity);
        if (createdNote) {
          newNoteIds.push(createdNote.id);
        }
      }
      this.timelineState.selectNotes(newNoteIds);
      this.update();
      this.saveUndo();
      console.log(`Pasted ${newNotes.length} note(s)`);
    }
  }

  private onDeleteFeedback(): void {
    // Delete was already handled by service
    this.update();
    this.saveUndo();
  }

  /**
    * Handle pointer cancel (e.g., pointer leaves window)
    */
  onDocumentPointerCancel(e: PointerEvent) {
    e.stopPropagation();
    const activeDrag = this.inputService.getDragState();
    this.restoreNoteGeometry(activeDrag.noteIds ?? []);
    this.cachedTimelineRect = null;
    this.clickedNoteIdOnPointerDown = null;
    this.dragWasActivated = false;
    this.inputService.cancelDrag();
    this.selectionService.cancelDragSelection();
    document.body.style.cssText = 'cursor: default !important;';
  }

  updateRows() {
    const laneEnds: number[] = [];
    this.noteLaneById.clear();

    const notes = [...(this.sequence ?? [])].sort((a, b) => {
      const startDifference = this.timeInBars(a.time) - this.timeInBars(b.time);
      return startDifference || a.id - b.id;
    });

    for (const note of notes) {
      const start = this.timeInBars(note.time);
      const end = start + this.durationInBars(note.length);
      let lane = laneEnds.findIndex((laneEnd) => laneEnd <= start + 0.000001);
      if (lane < 0) lane = laneEnds.length;

      laneEnds[lane] = end;
      this.noteLaneById.set(note.id, lane);
    }

    this.rows = Math.max(1, laneEnds.length);

  }

  /** Returns the Y position for the passed in note. Y position is for HTML */
  getNoteY = (note: SequenceObject) => {
    const lane = this.noteLaneById.get(note.id) ?? 0;
    return (this.wrapperHeight / this.rows) * lane;
  };

  /** Convert stored timeline positions to bar units for overlap layout. */
  private timeInBars(time: Tone.Unit.Time): number {
    if (typeof time === "number") return time;
    const barSeconds = Tone.Time("1m").toSeconds();
    return barSeconds > 0 ? Tone.Time(time).toSeconds() / barSeconds : 0;
  }

  private durationInBars(length: Tone.Unit.Time): number {
    return Math.max(0, this.timeInBars(length));
  }

  private restoreNoteGeometry(noteIds: number[]): void {
    const rect = this._timeline?.nativeElement?.getBoundingClientRect();
    if (!rect || this._bars <= 0) return;

    for (const noteId of noteIds) {
      const note = this.sequence?.find((item) => item.id === noteId);
      const noteElement = this._timeline.nativeElement.querySelector(
        `[data-note-id="${noteId}"]`,
      ) as HTMLElement | null;
      if (!note || !noteElement) continue;

      noteElement.style.left = `${(this.timeInBars(note.time) / this._bars) * rect.width}px`;
      noteElement.style.width = `${(this.durationInBars(note.length) / this._bars) * rect.width}px`;
    }
  }

  /** Returns the HTML height for the passed in note */
  updateNoteHeight() {
    return (this.noteHeight = this.wrapperHeight / this.rows);
  }

  updateWrapperHeight() {
    return (this.wrapperHeight = Math.max(100, this.rows * 36));
  }

  /**
   * Update row array for rendering timeline rows
   */
  updateRowArray() {
    this.rowArray = Array.from({ length: this.rows }, (_, i) => i);
  }

  /**
   * Handle row double-click to add a note to that row
   */
  onRowDblClick(e: MouseEvent) {
    e.stopPropagation();

    this.timelineRect = this.timeline.getBoundingClientRect();

    const width = this.timelineRect.width;
    const posX = e.clientX - this.timelineRect.left;

    let xInPercent = posX / width;
    let time = Math.round(this.bars * xInPercent * 1000) / 1000;

    this.addNote(time);
  }

  saveUndo() {
    Storage.saveUndo(JSON.stringify(this.sequencer.synthesizer.serializeOut()));
  }
}
