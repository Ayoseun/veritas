package alethia_escrow

import (
	"chain/runtime"
	"strconv"
	"strings"

	palethia "gno.land/p/g1744jj3ppr2gv0ux5jc7ktrafh4a98w9yank0l7/alethia"
	"gno.land/p/nt/ufmt/v0"
)

// Render renders the gnoweb Markdown dashboard for Alethia Escrows.
func Render(path string) string {
	var sb strings.Builder
	sb.WriteString("# Alethia Milestone & Bounty Escrows\n\n")
	sb.WriteString("Trustless milestone & bug-bounty escrows settled automatically via [Alethia Optimistic Oracle](/r/g1744jj3ppr2gv0ux5jc7ktrafh4a98w9yank0l7/alethia).\n\n")

	if escrows.Size() == 0 {
		sb.WriteString("*No escrows created yet.*\n")
		return sb.String()
	}

	sb.WriteString("| ID | Status | Title | Amount | Recipient | Deadline |\n")
	sb.WriteString("|---|---|---|---|---|---|\n")

	height := runtime.ChainHeight()
	escrows.ReverseIterate("", "", func(key string, value interface{}) bool {
		e := value.(Escrow)
		status := "LOCKED"
		if e.Released {
			status = "RELEASED"
		} else if e.Refunded {
			status = "REFUNDED"
		} else if height >= e.DeadlineHeight {
			status = "EXPIRED"
		}

		sb.WriteString(ufmt.Sprintf(
			"| #%d | **%s** | %s | %s | `%s` | #%d |\n",
			e.ID,
			status,
			e.Title,
			palethia.FormatUgnot(e.Amount),
			e.Recipient.String(),
			e.DeadlineHeight,
		))
		return false
	})

	_ = strconv.Itoa(0)
	return sb.String()
}
