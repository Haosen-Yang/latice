// macOS Finder entry point. Keep the whole application relocatable under App Translocation.
package main

import (
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"syscall"
)

func launch() error {
	executable, err := os.Executable()
	if err != nil {
		return err
	}
	contents := filepath.Dir(filepath.Dir(executable))
	arch := "arm64"
	if runtime.GOARCH == "amd64" {
		arch = "x64"
	}
	node := filepath.Join(contents, "Helpers", arch, "node")
	js := filepath.Join(contents, "Resources", "reader", "server", "start.mjs")
	// A Finder launch must always use the embedded runtime and the fixed local origin.
	os.Unsetenv("NODE_OPTIONS")
	os.Unsetenv("NODE_PATH")
	return syscall.Exec(node, []string{node, js}, os.Environ())
}

func main() {
	if err := launch(); err != nil {
		exec.Command("/usr/bin/osascript", "-e", `display alert "latice 无法启动" message "请重新解压完整安装包，将 latice 拖到应用程序文件夹，再打开。"`).Run()
		os.Exit(1)
	}
}
