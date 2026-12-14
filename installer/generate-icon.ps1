# Generates multi-resolution Windows .ico (installer/seedwave.ico) and PWA PNG (public/icon-192.png)
# using the bespoke SeedWave volcanic sunset S-wave & acoustic seed emblem.
Add-Type -AssemblyName System.Drawing

function New-RoundedRectPath {
    param([float]$x, [float]$y, [float]$w, [float]$h, [float]$r)
    $path = New-Object System.Drawing.Drawing2D.GraphicsPath
    $d = $r * 2
    $path.AddArc($x, $y, $d, $d, 180, 90)
    $path.AddArc($x + $w - $d, $y, $d, $d, 270, 90)
    $path.AddArc($x + $w - $d, $y + $h - $d, $d, $d, 0, 90)
    $path.AddArc($x, $y + $h - $d, $d, $d, 90, 90)
    $path.CloseFigure()
    return $path
}

function Render-SeedWaveBitmap {
    param([int]$Size)
    $bmp = New-Object System.Drawing.Bitmap($Size, $Size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $g.Clear([System.Drawing.Color]::Transparent)

    $s = [float]$Size / 64.0

    # 1. Squircle Base with volcanic sunset diagonal gradient (#FF8A2B -> #FF4814 -> #9E1622)
    $sqPath = New-RoundedRectPath (2 * $s) (2 * $s) (60 * $s) (60 * $s) (17 * $s)
    $bgBrush = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
        (New-Object System.Drawing.PointF((6 * $s), (4 * $s))),
        (New-Object System.Drawing.PointF((58 * $s), (60 * $s))),
        [System.Drawing.Color]::FromArgb(255, 255, 138, 43),
        [System.Drawing.Color]::FromArgb(255, 158, 22, 34)
    )
    $blend = New-Object System.Drawing.Drawing2D.ColorBlend(3)
    $blend.Colors = @(
        [System.Drawing.Color]::FromArgb(255, 255, 138, 43),
        [System.Drawing.Color]::FromArgb(255, 255, 72, 20),
        [System.Drawing.Color]::FromArgb(255, 158, 22, 34)
    )
    $blend.Positions = @(0.0, 0.48, 1.0)
    $bgBrush.InterpolationColors = $blend
    $g.FillPath($bgBrush, $sqPath)

    # Subtle glass rim
    $rimPen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(78, 255, 255, 255), [Math]::Max(1.0, 1.5 * $s))
    $rimPath = New-RoundedRectPath (2.75 * $s) (2.75 * $s) (58.5 * $s) (58.5 * $s) (16.25 * $s)
    $g.DrawPath($rimPen, $rimPath)

    # 2. Sculpted Kinetic S-Wave Ribbons (upper & lower interlocking white arcs)
    $penW = [Math]::Max(2.0, 4.6 * $s)
    $topPen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(255, 255, 250, 244), $penW)
    $topPen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
    $topPen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round

    $topPath = New-Object System.Drawing.Drawing2D.GraphicsPath
    $topPath.AddBezier(
        (New-Object System.Drawing.PointF((45 * $s), (21 * $s))),
        (New-Object System.Drawing.PointF((38 * $s), (13.5 * $s))),
        (New-Object System.Drawing.PointF((19.5 * $s), (15.5 * $s))),
        (New-Object System.Drawing.PointF((19.5 * $s), (26.2 * $s)))
    )
    $topPath.AddBezier(
        (New-Object System.Drawing.PointF((19.5 * $s), (26.2 * $s))),
        (New-Object System.Drawing.PointF((19.5 * $s), (33.0 * $s))),
        (New-Object System.Drawing.PointF((27.0 * $s), (34.4 * $s))),
        (New-Object System.Drawing.PointF((34.5 * $s), (35.5 * $s)))
    )
    $g.DrawPath($topPen, $topPath)

    $botPen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(245, 255, 224, 194), $penW)
    $botPen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
    $botPen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round

    $botPath = New-Object System.Drawing.Drawing2D.GraphicsPath
    $botPath.AddBezier(
        (New-Object System.Drawing.PointF((19 * $s), (43 * $s))),
        (New-Object System.Drawing.PointF((26 * $s), (50.5 * $s))),
        (New-Object System.Drawing.PointF((44.5 * $s), (48.5 * $s))),
        (New-Object System.Drawing.PointF((44.5 * $s), (37.8 * $s)))
    )
    $botPath.AddBezier(
        (New-Object System.Drawing.PointF((44.5 * $s), (37.8 * $s))),
        (New-Object System.Drawing.PointF((44.5 * $s), (31.0 * $s))),
        (New-Object System.Drawing.PointF((37.0 * $s), (29.6 * $s))),
        (New-Object System.Drawing.PointF((29.5 * $s), (28.5 * $s)))
    )
    $g.DrawPath($botPen, $botPath)

    # 3. Acoustic micro-nodes & glowing central Seed node
    $dotBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(230, 255, 243, 220))
    $rMicro = 2.3 * $s
    $g.FillEllipse($dotBrush, (14.5 * $s - $rMicro), (34.5 * $s - $rMicro), ($rMicro * 2), ($rMicro * 2))
    $g.FillEllipse($dotBrush, (49.5 * $s - $rMicro), (29.5 * $s - $rMicro), ($rMicro * 2), ($rMicro * 2))

    $coreBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::White)
    $rCore = 3.6 * $s
    $g.FillEllipse($coreBrush, (32 * $s - $rCore), (32 * $s - $rCore), ($rCore * 2), ($rCore * 2))

    $g.Dispose()
    return $bmp
}

$root = Split-Path -Parent $PSScriptRoot
$icoPath = Join-Path $PSScriptRoot "seedwave.ico"
$png192Path = Join-Path $root "public\icon-192.png"

# Save public/icon-192.png
$bmp192 = Render-SeedWaveBitmap 192
$bmp192.Save($png192Path, [System.Drawing.Imaging.ImageFormat]::Png)
$bmp192.Dispose()

# Build multi-size ICO (256, 64, 48, 32) with PNG frames
$sizes = @(256, 64, 48, 32)
$frames = @()
foreach ($sz in $sizes) {
    $b = Render-SeedWaveBitmap $sz
    $ms = New-Object System.IO.MemoryStream
    $b.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
    $b.Dispose()
    $frames += ,@($sz, $ms.ToArray())
    $ms.Dispose()
}

$fs = [System.IO.File]::Create($icoPath)
$bw = New-Object System.IO.BinaryWriter($fs)
# ICONDIR header
$bw.Write([uint16]0)             # reserved
$bw.Write([uint16]1)             # type = 1 (ICO)
$bw.Write([uint16]$frames.Count) # count

$offset = 6 + (16 * $frames.Count)
foreach ($f in $frames) {
    $sz = [int]$f[0]
    $bytes = [byte[]]$f[1]
    $dimByte = if ($sz -ge 256) { [byte]0 } else { [byte]$sz }
    $bw.Write($dimByte)
    $bw.Write($dimByte)
    $bw.Write([byte]0)
    $bw.Write([byte]0)
    $bw.Write([uint16]1)
    $bw.Write([uint16]32)
    $bw.Write([uint32]$bytes.Length)
    $bw.Write([uint32]$offset)
    $offset += $bytes.Length
}
foreach ($f in $frames) {
    $bw.Write([byte[]]$f[1])
}
$bw.Flush()
$bw.Close()
$fs.Close()

Write-Output "Generated $icoPath and $png192Path"
