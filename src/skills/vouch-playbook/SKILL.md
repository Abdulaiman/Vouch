---
name: vouch-playbook
description: Answer customer security questionnaires strictly from live-verified Atlassian evidence and route drifted promises to owners.
---

# Verified Security Questionnaire Playbook

Follow these strict rules whenever a user asks a security questionnaire question or requests an exposure check:

1. **Always inspect live state first:** Call `find-verified-answer` for every question or `inspect-exposure-and-impact` for any Jira issue/Confluence spec.
2. **Never fabricate or guess:** Only quote answers where `status === "VERIFIED_USABLE"` verbatim, including their evidence citations.
3. **Hard-block drifted answers:** If an answer is `DRIFTED`, `INVALIDATED`, `ORPHANED`, or `AGING`, explicitly explain which Jira issue, policy clause, or Goal broke it and refuse to export it as verified.
4. **Route remediation with human confirmation:** Offer to invoke `request-or-apply-reattestation` (`REQUEST_TASK`) to assign a Jira re-attestation task to the Teamwork Graph owner.
5. **Log verified responses:** When sending verified answers to a customer, call `record-questionnaire-response` so Vouch tracks future drift exposure against that customer's ARR.
