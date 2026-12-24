# Markdown Viewer

**English** | [Türkçe](README.tr.md)

A browser extension that shows, edits and saves the `.md` files on your computer, in Chrome and Edge. You can also draw on a document and highlight its text.

![Short demo: a document opens, text is highlighted, shapes are drawn, and the document is edited and saved](docs/en/demo.gif)

**[Download the latest version](../../releases/latest)** · [Install](#install) · [Use](#use) · [Troubleshooting](#troubleshooting)

## What it does

- **Read:** headings, tables, task lists, colored code blocks, footnotes, Mermaid diagrams and math formulas. A table of contents sits on the side, and there is a light and a dark theme.
- **Edit:** change the text right on the page. You don't need to know Markdown.
- **Draw:** highlight text and draw freehand lines, arrows, rectangles and ellipses. You can set the color, thickness and opacity.
- **Save:** to the same file or to a new one.
- **Stay up to date:** when another program changes the file, the page refreshes itself.

The interface is in Turkish if your browser is in Turkish, and in English otherwise.

| Drawing | Editing | Dark theme |
|:-:|:-:|:-:|
| ![Highlighted text, an arrow and an ellipse](docs/en/drawing.png) | ![The formatting toolbar and a list being edited](docs/en/editing.png) | ![A diagram, a formula and code in the dark theme](docs/en/dark.png) |

## Install

You need Chrome or Edge, version 122 or newer.

### 1. Download

1. Download `chrome-md-viewer-….zip` from the [latest release](../../releases/latest).
2. Right-click the zip, choose **Extract All**, and put it somewhere you will keep it, such as your `Documents` folder.

The browser runs the extension from this folder, so don't delete or move it later.

### 2. Add it to your browser

![The extensions page, with Developer mode at the top right and the Load unpacked button on the left](docs/en/install.png)

1. Type `chrome://extensions` in the address bar. In Edge, type `edge://extensions`.
2. Turn on **Developer mode**.
3. Click **Load unpacked** and choose the **`dist`** folder inside the folder you extracted.
4. Open the extension's **Details** page and check that **Allow access to file URLs** is on.

### 3. Try it

Drag `example.md` from the extracted folder into a browser window. The document from the demo above opens.

### 4. Open files with a double-click (optional)

1. Right-click an `.md` file and choose **Open with > Choose another app**.
2. Pick Chrome or Edge, then click **Always**.

### 5. Save without choosing the file (optional, Windows)

Browsers don't let extensions write outside the Downloads folder on their own. So the first time you save a file in another folder, you are asked to choose that file. A small helper removes this step:

1. Double-click **`install.cmd`** in the `helper` folder. It doesn't need administrator rights.
2. Click the extension's reload button on the extensions page, then reload any open `.md` tabs.

Windows may show a warning because the file came from the internet. If you like, open `install.cmd`, `install.ps1` and `write.ps1` in Notepad first to see what they do. They are short, readable scripts.

The helper only talks to this extension and only overwrites existing `.md` / `.markdown` files. It doesn't run in the background: it starts and closes with each save. It is installed in `%LOCALAPPDATA%\MarkdownViewerHelper`, for your Windows user only.

## Use

### Saving

| Button | Shortcut | What it does |
|---|---|---|
| **Save** | Ctrl+S | Writes to the open file |
| **Save as** | Ctrl+Shift+S | Asks for a place and a name, then writes a new file. The open file doesn't change |

While you are reading, these buttons only appear when there is something to save.

### Drawing and highlighting

| Tool | How to use it |
|---|---|
| **Highlight** | Drag over the text, or select the text first and then click the button |
| **Draw** | Choose freehand, line, arrow, rectangle or ellipse. Hold **Shift** for straight angles, squares and circles |
| **Eraser** | Drag over a drawing or a highlight |

- The last circle in the color list lets you pick any color. The button next to it opens the thickness and opacity settings.
- Ctrl+Z undoes, Ctrl+Y redoes, and Esc puts the tool away.
- When you save, drawings are stored as an invisible note at the end of the `.md` file. The document looks normal in other programs. If you delete that note, only the drawings are lost.

### While reading

- You can click task boxes (`- [ ]`) directly. The change is written to the file when you save.
- Write diagrams in a ` ```mermaid ` block, and formulas as `$x^2$` or `$$…$$`. While you edit, you see their source text.

## Privacy

The extension collects no data and sends nothing anywhere. Your documents stay on your computer, and preferences such as the theme and pen are kept in your browser. If a document you open contains an image from the internet, the browser loads that image from its own address.

| Permission | Why it is needed |
|---|---|
| File URLs | To read the `.md` file you open |
| Downloads | To save over files in the Downloads folder |
| Communicate with native applications | For the optional save helper |
| Storage | To remember your theme and pen preferences |

## Troubleshooting

| Problem | Solution |
|---|---|
| The `.md` file shows as plain text | Turn on **Allow access to file URLs** on the extension's **Details** page, then reload the tab |
| I have to choose the file when saving | Install the [save helper](#5-save-without-choosing-the-file-optional-windows) |
| The helper is installed but I am still asked | If you moved the extension's folder, double-click `install.cmd` again, then reload the extension and the tab |
| An unnecessary download window appears when saving | In the browser's download settings, turn off asking where to save each file |

## Update and remove

**Update:** extract the new zip over the same folder, then click the extension's reload button on the extensions page.

**Remove:** if you installed the helper, first double-click `uninstall.cmd` in the `helper` folder. Then click **Remove** on the extensions page and delete the folder.

## Development

You need Node.js 22.12 or 24.

```
npm install
npm run build
```

Then load the `dist` folder as described above.

| Command | What it does |
|---|---|
| `npm run typecheck` | Checks types |
| `npm test` | Runs the unit tests (Windows) |
| `npm run e2e -- chrome` | Runs the tests in a real browser (Windows). `edge` works too |
| `npm run package` | Builds the zip for release (Windows) |
| `npm run demo` | Records the images on this page again (Windows, needs ffmpeg) |

## License

[MIT](LICENSE). The licenses of the libraries and fonts it uses are in `THIRD-PARTY-LICENSES.txt` inside the zip.
