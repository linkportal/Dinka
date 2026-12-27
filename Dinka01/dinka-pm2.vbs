Set WshShell = CreateObject("WScript.Shell")
WshShell.CurrentDirectory = "C:\Dados\OneDrive\Codigo\MeuCodigo\Dinka\Dinka01"
pm2cmd = """" & WshShell.ExpandEnvironmentStrings("%APPDATA%") & "\npm\pm2.cmd"""
WshShell.Run "cmd /c " & pm2cmd & " resurrect", 0, False
Set WshShell = Nothing
