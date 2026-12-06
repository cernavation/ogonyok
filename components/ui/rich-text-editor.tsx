'use client'

import * as React from 'react'
import { createPortal } from 'react-dom'
import { Extension } from '@tiptap/core'
import Highlight from '@tiptap/extension-highlight'
import ImageExtension from '@tiptap/extension-image'
import Placeholder from '@tiptap/extension-placeholder'
import TextAlign from '@tiptap/extension-text-align'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import {
  type Editor,
  EditorContent,
  NodeViewWrapper,
  ReactNodeViewRenderer,
  type NodeViewProps,
  useEditor,
  useEditorState,
} from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Bold,
  Check,
  Code,
  ExternalLink,
  Heading1,
  Heading2,
  Heading3,
  Highlighter,
  ImagePlus,
  Italic,
  Link as LinkIcon,
  List,
  ListOrdered,
  Loader2,
  Lock,
  Minus,
  Pencil,
  Pilcrow,
  Quote,
  Redo,
  Strikethrough,
  Trash2,
  Underline as UnderlineIcon,
  Undo,
  Unlink,
  X,
} from 'lucide-react'

import { cn } from '@/lib/utils'
import {
  isRichTextHtml,
  sanitizeRichTextHtml,
  sanitizeRichTextUrl,
  stripImagesFromRichTextHtml,
} from '@/lib/ogonek/rich-text'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Separator } from '@/components/ui/separator'
import { Skeleton } from '@/components/ui/skeleton'
import { Toggle } from '@/components/ui/toggle'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'

const fakeSelectionPluginKey = new PluginKey('rich-text-editor-fake-selection')

interface FakeSelectionRange {
  from: number
  to: number
}

type FakeSelectionMeta = FakeSelectionRange | 'clear'

const SelectionHighlight = Extension.create({
  name: 'richTextEditorSelectionHighlight',

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: fakeSelectionPluginKey,
        state: {
          init: () => DecorationSet.empty,
          apply: (tr, old) => {
            const meta = tr.getMeta(fakeSelectionPluginKey) as FakeSelectionMeta | undefined
            if (meta === 'clear') return DecorationSet.empty
            if (meta) {
              const deco = Decoration.inline(meta.from, meta.to, { class: 'fake-selection' })
              return DecorationSet.create(tr.doc, [deco])
            }
            return old.map(tr.mapping, tr.doc)
          },
        },
        props: {
          decorations(state) {
            return this.getState(state)
          },
        },
      }),
    ]
  },
})

const showFakeSelection = (editor: Editor) => {
  const { from, to } = editor.state.selection
  if (from === to) return
  editor.view.dispatch(editor.state.tr.setMeta(fakeSelectionPluginKey, { from, to }))
}

const clearFakeSelection = (editor: Editor) => {
  editor.view.dispatch(editor.state.tr.setMeta(fakeSelectionPluginKey, 'clear'))
}

function escapeBasicHtml(str: string): string {
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

/**
 * Converts legacy plain-text entries (preserving \n line breaks) or HTML cleanly for Tiptap.
 */
export function normalizeInitialEditorContent(raw?: string | null): string {
  if (!raw || typeof raw !== 'string') return ''
  if (isRichTextHtml(raw)) {
    return sanitizeRichTextHtml(raw)
  }
  const normalized = raw.replace(/\r\n/g, '\n')
  if (!normalized.trim()) return ''
  return normalized
    .split('\n')
    .map((line) => (line ? `<p>${escapeBasicHtml(line)}</p>` : '<p></p>'))
    .join('')
}

function InlineEditorImageView({ node, selected, deleteNode }: NodeViewProps) {
  const src = typeof node.attrs.src === 'string' ? node.attrs.src : ''
  const alt = typeof node.attrs.alt === 'string' ? node.attrs.alt : 'Фото'

  return (
    <NodeViewWrapper
      as="figure"
      className="my-3 relative group inline-block max-w-full select-none"
      data-drag-handle
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt={alt}
        className={cn(
          'rounded-xl max-h-[320px] w-auto max-w-full object-contain border border-white/[0.1] bg-black block',
          selected && 'ring-2 ring-[#d76737]',
        )}
      />
      <button
        type="button"
        contentEditable={false}
        onClick={(e) => {
          e.preventDefault()
          e.stopPropagation()
          deleteNode()
        }}
        aria-label="Удалить изображение"
        title="Удалить изображение"
        className="absolute top-2 right-2 w-7 h-7 rounded-full bg-black/80 hover:bg-black text-white border border-white/25 flex items-center justify-center opacity-100 md:opacity-0 md:group-hover:opacity-100 focus:opacity-100 transition-opacity cursor-pointer shadow-md"
      >
        <X className="size-3.5" />
      </button>
    </NodeViewWrapper>
  )
}

const WinlogInlineImage = ImageExtension.extend({
  addNodeView() {
    return ReactNodeViewRenderer(InlineEditorImageView)
  },
})

export interface EditorCursorTriggerContext {
  textBefore: string
  caretOffsetInBlock: number
  fromPos: number
  isInsideCodeOrLink: boolean
}

export interface RichTextEditorHandle {
  focus: () => void
  getEditor: () => Editor | null
  insertImageUrl: (url: string, alt?: string) => void
  openImagePicker: () => void
  insertTextAtCursor: (text: string) => void
  replaceRangeWithText: (replaceCharsBeforeCursor: number, insertedText: string) => void
}

interface RichTextContextValue {
  editor: Editor
  linkPopoverOpenSignal: number
  triggerLinkPopover: () => void
  onUploadImages?: (files: File[]) => void | Promise<void>
  uploadingImages?: boolean
  canInsertImages: boolean
  photoLockTooltip: string
  imageButtonTooltip: string
  openImagePicker: () => void
}

const RichTextEditorContext = React.createContext<RichTextContextValue | null>(null)

const useRichTextContext = (): RichTextContextValue => {
  const ctx = React.useContext(RichTextEditorContext)
  if (!ctx) {
    throw new Error('Rich text editor parts must be rendered inside <RichTextEditor>.')
  }
  return ctx
}

const useRichTextEditor = (): Editor => useRichTextContext().editor

const contentClassName = cn(
  'text-[#f4f4f6] selection:bg-[#d76737]/25 min-w-0',
  '[&_.ProseMirror]:focus:outline-none',
  '[&_.ProseMirror_h1]:mt-4 [&_.ProseMirror_h1]:mb-2 [&_.ProseMirror_h1]:text-2xl [&_.ProseMirror_h1]:font-bold [&_.ProseMirror_h1]:text-white [&_.ProseMirror_h1]:leading-tight',
  '[&_.ProseMirror_h2]:mt-3.5 [&_.ProseMirror_h2]:mb-1.5 [&_.ProseMirror_h2]:text-xl [&_.ProseMirror_h2]:font-semibold [&_.ProseMirror_h2]:text-white [&_.ProseMirror_h2]:leading-snug',
  '[&_.ProseMirror_h3]:mt-3 [&_.ProseMirror_h3]:mb-1.5 [&_.ProseMirror_h3]:text-lg [&_.ProseMirror_h3]:font-semibold [&_.ProseMirror_h3]:text-white',
  '[&_.ProseMirror_p]:my-2 [&_.ProseMirror_p]:text-[16px] md:[&_.ProseMirror_p]:text-[15px] [&_.ProseMirror_p]:leading-relaxed [&_.ProseMirror_p:first-child]:mt-0 [&_.ProseMirror_p:last-child]:mb-0',
  '[&_.ProseMirror_ul]:my-2.5 [&_.ProseMirror_ul]:ms-5 [&_.ProseMirror_ul]:list-disc',
  '[&_.ProseMirror_ol]:my-2.5 [&_.ProseMirror_ol]:ms-5 [&_.ProseMirror_ol]:list-decimal',
  '[&_.ProseMirror_li]:my-1 [&_.ProseMirror_li_p]:my-0',
  '[&_.ProseMirror_a]:text-[#60a5fa] [&_.ProseMirror_a]:underline [&_.ProseMirror_a]:underline-offset-2 [&_.ProseMirror_a:hover]:text-[#93c5fd]',
  '[&_.ProseMirror_code]:rounded [&_.ProseMirror_code]:bg-white/[0.08] [&_.ProseMirror_code]:px-1.5 [&_.ProseMirror_code]:py-0.5 [&_.ProseMirror_code]:font-mono [&_.ProseMirror_code]:text-[13px] [&_.ProseMirror_code]:text-[#f4f4f6]',
  '[&_.ProseMirror_pre]:my-3 [&_.ProseMirror_pre]:overflow-x-auto [&_.ProseMirror_pre]:rounded-xl [&_.ProseMirror_pre]:border [&_.ProseMirror_pre]:border-white/[0.1] [&_.ProseMirror_pre]:bg-black [&_.ProseMirror_pre]:p-3.5 max-sm:[&_.ProseMirror_pre]:text-xs',
  '[&_.ProseMirror_pre_code]:bg-transparent [&_.ProseMirror_pre_code]:p-0 [&_.ProseMirror_pre_code]:text-sm [&_.ProseMirror_pre_code]:leading-relaxed',
  '[&_.ProseMirror_blockquote]:my-3 [&_.ProseMirror_blockquote]:border-s-2 [&_.ProseMirror_blockquote]:border-[#d76737] [&_.ProseMirror_blockquote]:ps-3.5 [&_.ProseMirror_blockquote]:text-white/75 [&_.ProseMirror_blockquote]:italic',
  '[&_.ProseMirror_hr]:my-4 [&_.ProseMirror_hr]:border-t [&_.ProseMirror_hr]:border-white/[0.1]',
  '[&_.ProseMirror_mark]:rounded [&_.ProseMirror_mark]:bg-[#d76737]/28 [&_.ProseMirror_mark]:px-1 [&_.ProseMirror_mark]:text-white',
  '[&_.ProseMirror_.fake-selection]:rounded-sm [&_.ProseMirror_.fake-selection]:bg-[#d76737]/25',
  '[&_.ProseMirror_p.is-editor-empty:first-child]:before:pointer-events-none [&_.ProseMirror_p.is-editor-empty:first-child]:before:float-start [&_.ProseMirror_p.is-editor-empty:first-child]:before:h-0 [&_.ProseMirror_p.is-editor-empty:first-child]:before:text-white/40 [&_.ProseMirror_p.is-editor-empty:first-child]:before:content-[attr(data-placeholder)]',
)

export interface RichTextEditorProps
  extends Omit<React.ComponentProps<'div'>, 'onChange'> {
  value?: string
  onValueChange?: (value: string) => void
  onChange?: (value: string) => void
  defaultValue?: string
  placeholder?: string
  editable?: boolean
  disabled?: boolean
  onFocus?: () => void
  onBlur?: () => void
  onUploadImages?: (files: File[]) => void | Promise<void>
  uploadingImages?: boolean
  canInsertImages?: boolean
  photoLockTooltip?: string
  imageButtonTooltip?: string
  onBlockedImageAction?: (source: 'toolbar' | 'paste' | 'drop') => void
  onCursorContextChange?: (ctx: EditorCursorTriggerContext) => void
  onEditorKeyDown?: (event: KeyboardEvent, editor: Editor) => boolean | void
  editorTestId?: string
  editorAriaLabel?: string
  className?: string
  children?: React.ReactNode
}

function readCursorTriggerContext(editor: Editor): EditorCursorTriggerContext {
  const { $from } = editor.state.selection
  const blockStart = $from.start()
  const textBefore = editor.state.doc.textBetween(blockStart, $from.pos, '\n', ' ')
  const isInsideCodeOrLink =
    editor.isActive('code') || editor.isActive('codeBlock') || editor.isActive('link')
  return {
    textBefore,
    caretOffsetInBlock: textBefore.length,
    fromPos: $from.pos,
    isInsideCodeOrLink,
  }
}

const RichTextEditor = React.forwardRef<RichTextEditorHandle, RichTextEditorProps>(
  (
    {
      value,
      onValueChange,
      onChange,
      defaultValue = '',
      placeholder = 'Write something…',
      editable = true,
      disabled = false,
      onFocus,
      onBlur,
      onUploadImages,
      uploadingImages = false,
      canInsertImages = true,
      photoLockTooltip = 'Вставка фото в записи доступна на тарифе Премиум и Ultra',
      imageButtonTooltip = 'Вставить фото в текст',
      onBlockedImageAction,
      onCursorContextChange,
      onEditorKeyDown,
      editorTestId,
      editorAriaLabel,
      className,
      children,
      ...props
    },
    ref,
  ) => {
    const isEditable = editable && !disabled
    const [linkPopoverOpenSignal, setLinkPopoverOpenSignal] = React.useState(0)
    const fileInputRef = React.useRef<HTMLInputElement | null>(null)
    const lastEmittedHtmlRef = React.useRef<string | null>(null)

    const onChangeRef = React.useRef(onValueChange ?? onChange)
    const onFocusRef = React.useRef(onFocus)
    const onBlurRef = React.useRef(onBlur)
    const onUploadImagesRef = React.useRef(onUploadImages)
    const canInsertImagesRef = React.useRef(canInsertImages)
    const onBlockedImageRef = React.useRef(onBlockedImageAction)
    const onCursorContextRef = React.useRef(onCursorContextChange)
    const onKeyDownRef = React.useRef(onEditorKeyDown)
    const placeholderRef = React.useRef(placeholder)

    React.useLayoutEffect(() => {
      onChangeRef.current = onValueChange ?? onChange
      onFocusRef.current = onFocus
      onBlurRef.current = onBlur
      onUploadImagesRef.current = onUploadImages
      canInsertImagesRef.current = canInsertImages
      onBlockedImageRef.current = onBlockedImageAction
      onCursorContextRef.current = onCursorContextChange
      onKeyDownRef.current = onEditorKeyDown
    })

    const triggerLinkPopover = React.useCallback(() => {
      setLinkPopoverOpenSignal((n) => n + 1)
    }, [])

    const initialHtml = React.useMemo(
      () => normalizeInitialEditorContent(value ?? defaultValue),
      // Intentionally only computed on initial mount of this keyed instance
      // eslint-disable-next-line react-hooks/exhaustive-deps
      [],
    )

    const editor = useEditor({
      extensions: [
        StarterKit.configure({
          heading: { levels: [1, 2, 3] },
          bulletList: { keepMarks: true, keepAttributes: false },
          orderedList: { keepMarks: true, keepAttributes: false },
          link: {
            openOnClick: false,
            autolink: true,
            linkOnPaste: true,
            HTMLAttributes: {
              class: 'text-[#60a5fa] underline underline-offset-2 hover:text-[#93c5fd]',
              rel: 'noopener noreferrer',
              target: '_blank',
            },
          },
        }),
        TextAlign.configure({ types: ['heading', 'paragraph'] }),
        Highlight.configure({ multicolor: false }),
        WinlogInlineImage.configure({
          inline: false,
          allowBase64: false,
          HTMLAttributes: {
            class:
              'rounded-xl max-h-[320px] w-auto max-w-full object-contain my-3 border border-white/[0.1] block',
          },
        }),
        Placeholder.configure({
          placeholder: () => placeholderRef.current,
          emptyEditorClass: 'is-editor-empty',
        }),
        SelectionHighlight,
      ],
      content: initialHtml,
      editable: isEditable,
      immediatelyRender: false,
      onUpdate: ({ editor: e }) => {
        const html = e.getHTML()
        lastEmittedHtmlRef.current = html
        onChangeRef.current?.(html)
        onCursorContextRef.current?.(readCursorTriggerContext(e))
      },
      onSelectionUpdate: ({ editor: e }) => {
        onCursorContextRef.current?.(readCursorTriggerContext(e))
      },
      onFocus: () => onFocusRef.current?.(),
      onBlur: () => onBlurRef.current?.(),
      editorProps: {
        attributes: {
          class:
            'focus:outline-none min-h-[180px] sm:min-h-[210px] px-3.5 py-3 text-[16px] md:text-[15px] leading-relaxed',
          ...(editorTestId ? { 'data-testid': editorTestId } : {}),
          ...(editorAriaLabel ? { 'aria-label': editorAriaLabel } : {}),
        },
        handleKeyDown: (_view, event) => {
          if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
            event.preventDefault()
            triggerLinkPopover()
            return true
          }
          if (editor && onKeyDownRef.current) {
            const consumed = onKeyDownRef.current(event, editor)
            if (consumed === true) return true
          }
          return false
        },
        transformPastedHTML: (html) => {
          if (!canInsertImagesRef.current && /<img\b/i.test(html)) {
            onBlockedImageRef.current?.('paste')
            return stripImagesFromRichTextHtml(html)
          }
          return html
        },
        handlePaste: (_view, event) => {
          const files: File[] = []
          const items = event.clipboardData?.items
          if (items) {
            for (let i = 0; i < items.length; i++) {
              const it = items[i]
              if (it.type.startsWith('image/')) {
                const file = it.getAsFile()
                if (file) files.push(file)
              }
            }
          }
          if (files.length > 0) {
            if (!canInsertImagesRef.current) {
              event.preventDefault()
              onBlockedImageRef.current?.('paste')
              return true
            }
            if (onUploadImagesRef.current) {
              event.preventDefault()
              void onUploadImagesRef.current(files)
              return true
            }
          }
          return false
        },
        handleDrop: (_view, event) => {
          const dtFiles = event.dataTransfer?.files
          const images = dtFiles ? Array.from(dtFiles).filter((f) => f.type.startsWith('image/')) : []
          const droppedHtml = event.dataTransfer?.getData('text/html') || ''
          if (!canInsertImagesRef.current && (images.length > 0 || /<img\b/i.test(droppedHtml))) {
            event.preventDefault()
            onBlockedImageRef.current?.('drop')
            return true
          }
          if (images.length > 0 && onUploadImagesRef.current) {
            event.preventDefault()
            void onUploadImagesRef.current(images)
            return true
          }
          return false
        },
      },
    })

    React.useEffect(() => {
      if (!editor || value === undefined) return
      if (value === lastEmittedHtmlRef.current) return
      const currentHtml = editor.getHTML()
      const normalized = normalizeInitialEditorContent(value)
      if (normalized !== currentHtml && value !== currentHtml) {
        const { from, to } = editor.state.selection
        editor.commands.setContent(normalized, { emitUpdate: false })
        lastEmittedHtmlRef.current = editor.getHTML()
        const end = editor.state.doc.content.size
        editor.commands.setTextSelection({
          from: Math.min(from, end),
          to: Math.min(to, end),
        })
      }
    }, [value, editor])

    React.useEffect(() => {
      if (editor && editor.isEditable !== isEditable) {
        editor.setEditable(isEditable)
      }
    }, [isEditable, editor])

    React.useEffect(() => {
      if (placeholderRef.current === placeholder) return
      placeholderRef.current = placeholder
      if (editor) editor.view.dispatch(editor.state.tr)
    }, [placeholder, editor])

    const openImagePicker = React.useCallback(() => {
      if (!canInsertImagesRef.current) {
        onBlockedImageRef.current?.('toolbar')
        return
      }
      fileInputRef.current?.click()
    }, [])

    React.useImperativeHandle(
      ref,
      () => ({
        focus: () => editor?.commands.focus(),
        getEditor: () => editor ?? null,
        openImagePicker,
        insertImageUrl: (url: string, alt?: string) => {
          if (!editor) return
          if (!canInsertImagesRef.current) {
            onBlockedImageRef.current?.('toolbar')
            return
          }
          const safeUrl = sanitizeRichTextUrl(url)
          if (!safeUrl) return
          editor.chain().focus().setImage({ src: safeUrl, alt: alt || 'Фото' }).run()
        },
        insertTextAtCursor: (text: string) => {
          if (!editor) return
          const { $from } = editor.state.selection
          const blockStart = $from.start()
          const before = editor.state.doc.textBetween(blockStart, $from.pos, '\n', ' ')
          const prevChar = before.length > 0 ? before[before.length - 1] : ''
          const needsSpace = Boolean(prevChar && !/[\s([{"«—–-]/.test(prevChar))
          editor.chain().focus().insertContent(needsSpace ? ` ${text}` : text).run()
        },
        replaceRangeWithText: (replaceCharsBeforeCursor: number, insertedText: string) => {
          if (!editor) return
          const to = editor.state.selection.from
          const from = Math.max(1, to - replaceCharsBeforeCursor)
          editor.chain().focus().insertContentAt({ from, to }, insertedText).run()
        },
      }),
      [editor, openImagePicker],
    )

    const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
      const files = Array.from(e.target.files || []).filter((f) => f.type.startsWith('image/'))
      e.target.value = ''
      if (!canInsertImagesRef.current) {
        onBlockedImageRef.current?.('toolbar')
        return
      }
      if (files.length > 0 && onUploadImagesRef.current) {
        void onUploadImagesRef.current(files)
      }
    }

    if (!editor) {
      return (
        <div
          data-slot="rich-text-editor"
          className={cn(
            'grow rounded-2xl border border-white/[0.1] bg-[#060608]',
            className,
          )}
        >
          <div className="flex flex-wrap items-center gap-1.5 border-b border-white/[0.1] p-2 bg-[#0a0a0d] rounded-t-2xl">
            {Array.from({ length: 12 }).map((_, i) => (
              <Skeleton key={i} className="size-7 rounded" />
            ))}
          </div>
          <div className="min-h-[180px] space-y-2.5 px-3.5 py-3">
            <Skeleton className="h-4 w-3/4" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-5/6" />
          </div>
        </div>
      )
    }

    return (
      <RichTextEditorContext.Provider
        value={{
          editor,
          linkPopoverOpenSignal,
          triggerLinkPopover,
          onUploadImages,
          uploadingImages,
          canInsertImages,
          photoLockTooltip,
          imageButtonTooltip,
          openImagePicker,
        }}
      >
        <div
          data-slot="rich-text-editor"
          aria-disabled={disabled || undefined}
          className={cn(
            'rounded-2xl border border-white/[0.1] bg-[#060608] transition-[border-color,box-shadow] focus-within:border-[#d76737]/60 focus-within:ring-2 focus-within:ring-[#d76737]/20 min-w-0 max-w-full overflow-hidden',
            disabled && 'cursor-not-allowed opacity-50',
            className,
          )}
          {...props}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            multiple
            onChange={handleFileInputChange}
            className="sr-only"
            aria-hidden="true"
            tabIndex={-1}
          />
          {children ?? (
            <>
              {isEditable && <RichTextEditorToolbar />}
              <RichTextEditorContent />
              {isEditable && <RichTextEditorLinkBubble />}
            </>
          )}
        </div>
      </RichTextEditorContext.Provider>
    )
  },
)
RichTextEditor.displayName = 'RichTextEditor'

const RichTextEditorContent = ({ className, ...props }: React.ComponentProps<'div'>) => {
  const editor = useRichTextEditor()

  return (
    <div
      data-slot="rich-text-editor-content"
      className={cn(contentClassName, 'max-h-[340px] sm:max-h-[400px] overflow-y-auto', className)}
      {...props}
    >
      <EditorContent editor={editor} />
    </div>
  )
}

const RichTextEditorToolbar = ({
  className,
  children,
  ...props
}: React.ComponentProps<'div'>) => {
  const { uploadingImages } = useRichTextContext()

  return (
    <TooltipProvider delayDuration={250}>
      <div
        data-slot="rich-text-editor-toolbar"
        className={cn(
          'flex items-center gap-0.5 border-b border-white/[0.1] bg-[#0a0a0d] px-1.5 py-1.5 flex-nowrap overflow-x-auto no-scrollbar md:flex-wrap md:overflow-x-visible',
          className,
        )}
        {...props}
      >
        {children ?? <DefaultToolbar />}
        {uploadingImages && (
          <span
            data-testid="richtext-uploading-indicator"
            className="ml-auto inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#d76737]/15 border border-[#d76737]/30 text-[#d76737] text-[11px] font-semibold shrink-0 whitespace-nowrap"
          >
            <Loader2 className="size-3 animate-spin" />
            <span>Загрузка…</span>
          </span>
        )}
      </div>
    </TooltipProvider>
  )
}

export interface RichTextEditorButtonProps
  extends Omit<
    React.ComponentProps<typeof Toggle>,
    'children' | 'pressed' | 'onPressedChange'
  > {
  tooltip: string
  pressed?: boolean
  onPressedChange?: () => void
  children: React.ReactNode
}

const RichTextEditorButton = ({
  tooltip,
  pressed = false,
  onPressedChange,
  disabled,
  className,
  children,
  ...props
}: RichTextEditorButtonProps) => {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Toggle
          data-slot="rich-text-editor-button"
          size="sm"
          pressed={pressed}
          onMouseDown={(e) => e.preventDefault()}
          onPressedChange={onPressedChange}
          disabled={disabled}
          aria-label={tooltip}
          className={className}
          {...props}
        >
          {children}
        </Toggle>
      </TooltipTrigger>
      <TooltipContent side="top">{tooltip}</TooltipContent>
    </Tooltip>
  )
}

const RichTextEditorSeparator = ({
  className,
  ...props
}: React.ComponentProps<typeof Separator>) => {
  return (
    <Separator
      data-slot="rich-text-editor-separator"
      orientation="vertical"
      className={cn('mx-1 h-5 shrink-0', className)}
      {...props}
    />
  )
}

const RichTextEditorLinkPopover = () => {
  const { editor, linkPopoverOpenSignal } = useRichTextContext()
  const [open, setOpen] = React.useState(false)
  const [url, setUrl] = React.useState('')
  const inputRef = React.useRef<HTMLInputElement>(null)

  const isLink = useEditorState({
    editor,
    selector: ({ editor: e }) => e.isActive('link'),
  })

  const handleOpen = React.useCallback(
    (nextOpen: boolean) => {
      if (nextOpen) {
        const existing = editor.getAttributes('link').href as string | undefined
        setUrl(existing ?? '')
        showFakeSelection(editor)
      } else {
        clearFakeSelection(editor)
      }
      setOpen(nextOpen)
    },
    [editor],
  )

  React.useEffect(() => {
    if (linkPopoverOpenSignal > 0) {
      handleOpen(true)
    }
  }, [linkPopoverOpenSignal, handleOpen])

  const applyLink = () => {
    clearFakeSelection(editor)
    const raw = url.trim()
    if (!raw) {
      editor.chain().focus().extendMarkRange('link').unsetLink().run()
      setOpen(false)
      return
    }
    const normalizedInput = /^[a-z]+:/i.test(raw) ? raw : `https://${raw}`
    const safe = sanitizeRichTextUrl(normalizedInput)
    if (!safe) return
    editor.chain().focus().extendMarkRange('link').setLink({ href: safe }).run()
    setOpen(false)
  }

  const removeLink = () => {
    clearFakeSelection(editor)
    editor.chain().focus().extendMarkRange('link').unsetLink().run()
    setOpen(false)
  }

  return (
    <Popover open={open} onOpenChange={handleOpen}>
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <Toggle
              data-slot="rich-text-editor-link-trigger"
              data-testid="richtext-link-btn"
              size="sm"
              pressed={isLink}
              aria-label="Ссылка (Cmd+K)"
            >
              <LinkIcon className="size-4" />
            </Toggle>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent side="top">Ссылка (Cmd+K)</TooltipContent>
      </Tooltip>

      <PopoverContent
        data-slot="rich-text-editor-link-popover"
        className="w-80 p-3"
        align="start"
        onOpenAutoFocus={(e) => {
          e.preventDefault()
          inputRef.current?.focus()
        }}
        onCloseAutoFocus={(e) => {
          e.preventDefault()
          editor.commands.focus()
        }}
      >
        <form
          className="flex items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            applyLink()
          }}
        >
          <Input
            ref={inputRef}
            type="url"
            placeholder="https://winlog.life"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            className="h-8 text-sm"
          />
          <Button type="submit" variant="ghost" size="icon-sm" aria-label="Применить ссылку">
            <Check className="size-4 text-[#d76737]" />
          </Button>
          {isLink && (
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="Удалить ссылку"
              onClick={removeLink}
            >
              <Trash2 className="size-4 text-rose-400" />
            </Button>
          )}
        </form>
      </PopoverContent>
    </Popover>
  )
}

interface LinkTarget {
  el: HTMLAnchorElement
  href: string
}

const RichTextEditorLinkBubble = () => {
  const editor = useRichTextEditor()
  const [target, setTarget] = React.useState<LinkTarget | null>(null)
  const [editing, setEditing] = React.useState(false)
  const [draft, setDraft] = React.useState('')
  const editingRef = React.useRef(false)
  const hideTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null)
  const inputRef = React.useRef<HTMLInputElement>(null)
  const rafRef = React.useRef(0)
  const [, reposition] = React.useReducer((n: number) => n + 1, 0)

  React.useEffect(() => {
    editingRef.current = editing
  }, [editing])

  const clearHide = React.useCallback(() => {
    if (hideTimer.current) {
      clearTimeout(hideTimer.current)
      hideTimer.current = null
    }
  }, [])

  React.useEffect(
    () => () => {
      cancelAnimationFrame(rafRef.current)
      clearHide()
    },
    [clearHide],
  )

  const linkFromNode = React.useCallback((node: Node | null | undefined): HTMLAnchorElement | null => {
    const el = node instanceof HTMLElement ? node : node?.parentElement
    return el?.closest('a') ?? null
  }, [])

  const linkAtSelection = React.useCallback((): HTMLAnchorElement | null => {
    if (!editor.isEditable || !editor.isActive('link')) return null
    return linkFromNode(editor.view.domAtPos(editor.state.selection.from).node)
  }, [editor, linkFromNode])

  const show = React.useCallback((el: HTMLAnchorElement) => {
    const href = el.getAttribute('href') ?? ''
    setTarget((prev) => (prev && prev.el === el && prev.href === href ? prev : { el, href }))
  }, [])

  const scheduleHide = React.useCallback(() => {
    clearHide()
    hideTimer.current = setTimeout(() => {
      if (editingRef.current) return
      const el = linkAtSelection()
      if (el) show(el)
      else setTarget(null)
    }, 200)
  }, [clearHide, linkAtSelection, show])

  React.useEffect(() => {
    const onSelect = () => {
      if (editingRef.current) return
      const el = linkAtSelection()
      if (el) {
        clearHide()
        show(el)
      } else {
        scheduleHide()
      }
    }
    editor.on('selectionUpdate', onSelect)
    return () => {
      editor.off('selectionUpdate', onSelect)
    }
  }, [editor, linkAtSelection, show, clearHide, scheduleHide])

  React.useEffect(() => {
    const dom = editor.view.dom
    const onOver = (e: Event) => {
      if (!editor.isEditable) return
      const el = linkFromNode(e.target as Node | null)
      if (el) {
        clearHide()
        show(el)
      }
    }
    const onOut = () => scheduleHide()
    dom.addEventListener('mouseover', onOver)
    dom.addEventListener('mouseout', onOut)
    return () => {
      dom.removeEventListener('mouseover', onOver)
      dom.removeEventListener('mouseout', onOut)
    }
  }, [editor, linkFromNode, show, clearHide, scheduleHide])

  React.useEffect(() => {
    if (!target) return
    let raf = 0
    const scheduleReposition = () => {
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(reposition)
    }
    window.addEventListener('scroll', scheduleReposition, true)
    window.addEventListener('resize', scheduleReposition)
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('scroll', scheduleReposition, true)
      window.removeEventListener('resize', scheduleReposition)
    }
  }, [target])

  React.useEffect(() => {
    if (editing) inputRef.current?.focus()
  }, [editing])

  if (typeof document === 'undefined' || !target || !target.el.isConnected) {
    return null
  }

  const rect = target.el.getBoundingClientRect()
  if (rect.width === 0 && rect.height === 0) return null
  const below = rect.top < 64

  const selectLink = () => {
    const from = editor.view.posAtDOM(target.el, 0)
    const to = from + (target.el.textContent?.length ?? 0)
    return editor.chain().focus().setTextSelection({ from, to }).extendMarkRange('link')
  }

  const applyEdit = () => {
    const raw = draft.trim()
    setEditing(false)
    if (!raw) {
      selectLink().unsetLink().run()
      setTarget(null)
      return
    }
    const normalized = /^[a-z]+:/i.test(raw) ? raw : `https://${raw}`
    const safe = sanitizeRichTextUrl(normalized)
    if (!safe) return
    selectLink().setLink({ href: safe }).run()
    cancelAnimationFrame(rafRef.current)
    rafRef.current = requestAnimationFrame(() => {
      const el = linkAtSelection()
      if (el) show(el)
      else setTarget(null)
    })
  }

  const removeLink = () => {
    selectLink().unsetLink().run()
    setEditing(false)
    setTarget(null)
  }

  const closeBubble = () => {
    setEditing(false)
    setTarget(null)
    editor.commands.focus()
  }

  return createPortal(
    <div
      data-slot="rich-text-editor-link-bubble"
      role="dialog"
      aria-label="Ссылка"
      onMouseEnter={clearHide}
      onMouseLeave={scheduleHide}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault()
          e.stopPropagation()
          closeBubble()
        }
      }}
      style={{
        position: 'fixed',
        top: below ? rect.bottom + 8 : rect.top - 8,
        left: Math.max(8, rect.left),
        transform: below ? undefined : 'translateY(-100%)',
      }}
      className="z-[145] flex max-w-[min(22rem,calc(100vw-1rem))] items-center gap-1 rounded-xl border border-white/[0.14] bg-[#0a0a0d] p-1 text-[#f4f4f6] shadow-[0_14px_40px_rgba(0,0,0,0.85)]"
    >
      {editing ? (
        <form
          className="flex items-center gap-1"
          onSubmit={(e) => {
            e.preventDefault()
            applyEdit()
          }}
        >
          <Input
            ref={inputRef}
            type="url"
            dir="ltr"
            placeholder="https://winlog.life"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            className="h-8 w-56 text-sm"
          />
          <Button type="submit" variant="ghost" size="icon-sm" aria-label="Применить">
            <Check className="size-4 text-[#d76737]" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="Отмена"
            onClick={() => setEditing(false)}
          >
            <X className="size-4" />
          </Button>
        </form>
      ) : (
        <>
          <a
            href={target.href}
            target="_blank"
            rel="noopener noreferrer"
            dir="ltr"
            className="flex min-w-0 items-center gap-1.5 px-2 text-sm text-[#60a5fa] underline underline-offset-2 hover:text-[#93c5fd]"
          >
            <ExternalLink className="size-3.5 shrink-0" />
            <span className="truncate">{target.href}</span>
          </a>
          <RichTextEditorSeparator className="h-5" />
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="Изменить ссылку"
            onClick={() => {
              setDraft(target.href)
              setEditing(true)
            }}
          >
            <Pencil className="size-4" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="Удалить ссылку"
            onClick={removeLink}
          >
            <Unlink className="size-4 text-rose-400" />
          </Button>
        </>
      )}
    </div>,
    document.body,
  )
}

const DefaultToolbar = () => {
  const {
    editor,
    onUploadImages,
    canInsertImages,
    photoLockTooltip,
    imageButtonTooltip,
    openImagePicker,
  } = useRichTextContext()
  const state = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      canUndo: e.can().undo(),
      canRedo: e.can().redo(),
      isParagraph: e.isActive('paragraph'),
      isHeading1: e.isActive('heading', { level: 1 }),
      isHeading2: e.isActive('heading', { level: 2 }),
      isHeading3: e.isActive('heading', { level: 3 }),
      isBold: e.isActive('bold'),
      isItalic: e.isActive('italic'),
      isUnderline: e.isActive('underline'),
      isStrike: e.isActive('strike'),
      isCode: e.isActive('code'),
      isHighlight: e.isActive('highlight'),
      isAlignLeft: e.isActive({ textAlign: 'left' }),
      isAlignCenter: e.isActive({ textAlign: 'center' }),
      isAlignRight: e.isActive({ textAlign: 'right' }),
      isAlignJustify: e.isActive({ textAlign: 'justify' }),
      isBulletList: e.isActive('bulletList'),
      isOrderedList: e.isActive('orderedList'),
      isBlockquote: e.isActive('blockquote'),
    }),
  })

  return (
    <>
      <RichTextEditorButton
        tooltip="Отменить (Cmd+Z)"
        onPressedChange={() => editor.chain().focus().undo().run()}
        disabled={!state.canUndo}
      >
        <Undo className="size-4" />
      </RichTextEditorButton>
      <RichTextEditorButton
        tooltip="Повторить (Cmd+Shift+Z)"
        onPressedChange={() => editor.chain().focus().redo().run()}
        disabled={!state.canRedo}
      >
        <Redo className="size-4" />
      </RichTextEditorButton>

      <RichTextEditorSeparator />

      <RichTextEditorButton
        tooltip="Обычный текст"
        pressed={state.isParagraph}
        onPressedChange={() => editor.chain().focus().setParagraph().run()}
      >
        <Pilcrow className="size-4" />
      </RichTextEditorButton>
      <RichTextEditorButton
        tooltip="Заголовок 1"
        pressed={state.isHeading1}
        onPressedChange={() => editor.chain().focus().toggleHeading({ level: 1 }).run()}
      >
        <Heading1 className="size-4" />
      </RichTextEditorButton>
      <RichTextEditorButton
        tooltip="Заголовок 2"
        pressed={state.isHeading2}
        onPressedChange={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
      >
        <Heading2 className="size-4" />
      </RichTextEditorButton>
      <RichTextEditorButton
        tooltip="Заголовок 3"
        pressed={state.isHeading3}
        onPressedChange={() => editor.chain().focus().toggleHeading({ level: 3 }).run()}
      >
        <Heading3 className="size-4" />
      </RichTextEditorButton>

      <RichTextEditorSeparator />

      <RichTextEditorButton
        tooltip="Жирный (Cmd+B)"
        data-testid="richtext-bold-btn"
        pressed={state.isBold}
        onPressedChange={() => editor.chain().toggleBold().focus().run()}
      >
        <Bold className="size-4" />
      </RichTextEditorButton>
      <RichTextEditorButton
        tooltip="Курсив (Cmd+I)"
        data-testid="richtext-italic-btn"
        pressed={state.isItalic}
        onPressedChange={() => editor.chain().toggleItalic().focus().run()}
      >
        <Italic className="size-4" />
      </RichTextEditorButton>
      <RichTextEditorButton
        tooltip="Подчёркнутый (Cmd+U)"
        pressed={state.isUnderline}
        onPressedChange={() => editor.chain().toggleUnderline().focus().run()}
      >
        <UnderlineIcon className="size-4" />
      </RichTextEditorButton>
      <RichTextEditorButton
        tooltip="Зачёркнутый (Cmd+Shift+S)"
        pressed={state.isStrike}
        onPressedChange={() => editor.chain().toggleStrike().focus().run()}
      >
        <Strikethrough className="size-4" />
      </RichTextEditorButton>
      <RichTextEditorButton
        tooltip="Маркер"
        data-testid="richtext-highlight-btn"
        pressed={state.isHighlight}
        onPressedChange={() => editor.chain().toggleHighlight().focus().run()}
      >
        <Highlighter className="size-4" />
      </RichTextEditorButton>
      <RichTextEditorButton
        tooltip="Код"
        pressed={state.isCode}
        onPressedChange={() => editor.chain().toggleCode().focus().run()}
      >
        <Code className="size-4" />
      </RichTextEditorButton>

      <RichTextEditorSeparator />

      <RichTextEditorLinkPopover />

      {onUploadImages && (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              data-testid="richtext-insert-image-btn"
              data-locked={canInsertImages ? undefined : 'true'}
              onMouseDown={(e) => e.preventDefault()}
              onClick={openImagePicker}
              aria-label={canInsertImages ? 'Вставить фото' : 'Вставить фото (доступно на Премиум и Ultra)'}
              className={cn(
                'relative h-8 w-8 rounded-md cursor-pointer shrink-0',
                canInsertImages
                  ? 'text-white/75 hover:bg-white/[0.08] hover:text-white'
                  : 'text-white/35 hover:bg-white/[0.06] hover:text-white/70',
              )}
            >
              <ImagePlus className="size-4" />
              {!canInsertImages && (
                <Lock
                  data-testid="richtext-insert-image-lock"
                  className="size-2.5 text-[#d76737] absolute bottom-0.5 right-0.5 bg-[#0a0a0d] rounded-full"
                  aria-hidden="true"
                />
              )}
            </Button>
          </TooltipTrigger>
          <TooltipContent side="top">
            {canInsertImages ? imageButtonTooltip : photoLockTooltip}
          </TooltipContent>
        </Tooltip>
      )}

      <RichTextEditorSeparator />

      <RichTextEditorButton
        tooltip="Маркированный список"
        data-testid="richtext-bullet-list-btn"
        pressed={state.isBulletList}
        onPressedChange={() => editor.chain().focus().toggleBulletList().run()}
      >
        <List className="size-4" />
      </RichTextEditorButton>
      <RichTextEditorButton
        tooltip="Нумерованный список"
        data-testid="richtext-ordered-list-btn"
        pressed={state.isOrderedList}
        onPressedChange={() => editor.chain().focus().toggleOrderedList().run()}
      >
        <ListOrdered className="size-4" />
      </RichTextEditorButton>
      <RichTextEditorButton
        tooltip="Цитата"
        pressed={state.isBlockquote}
        onPressedChange={() => editor.chain().focus().toggleBlockquote().run()}
      >
        <Quote className="size-4" />
      </RichTextEditorButton>
      <RichTextEditorButton
        tooltip="Разделитель"
        onPressedChange={() => editor.chain().focus().setHorizontalRule().run()}
      >
        <Minus className="size-4" />
      </RichTextEditorButton>

      <RichTextEditorSeparator />

      <RichTextEditorButton
        tooltip="По левому краю"
        pressed={state.isAlignLeft}
        onPressedChange={() => editor.chain().focus().setTextAlign('left').run()}
      >
        <AlignLeft className="size-4" />
      </RichTextEditorButton>
      <RichTextEditorButton
        tooltip="По центру"
        pressed={state.isAlignCenter}
        onPressedChange={() => editor.chain().focus().setTextAlign('center').run()}
      >
        <AlignCenter className="size-4" />
      </RichTextEditorButton>
      <RichTextEditorButton
        tooltip="По правому краю"
        pressed={state.isAlignRight}
        onPressedChange={() => editor.chain().focus().setTextAlign('right').run()}
      >
        <AlignRight className="size-4" />
      </RichTextEditorButton>
      <RichTextEditorButton
        tooltip="По ширине"
        pressed={state.isAlignJustify}
        onPressedChange={() => editor.chain().focus().setTextAlign('justify').run()}
      >
        <AlignJustify className="size-4" />
      </RichTextEditorButton>
    </>
  )
}

export {
  RichTextEditor,
  RichTextEditorToolbar,
  RichTextEditorButton,
  RichTextEditorSeparator,
  RichTextEditorContent,
  RichTextEditorLinkPopover,
  RichTextEditorLinkBubble,
  useRichTextEditor,
}

export default RichTextEditor
