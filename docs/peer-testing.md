# Try WorkWise with a peer

This walkthrough is for a college peer testing the workflow through Swagger.
Use fictional names, company information and cover letters. Prepare two different
accounts: a company owner and an applicant. Record observations in issues without
passwords, tokens, email addresses or resumes.

## Job and application workflow

1. Open `/docs`. Register and authorize as the owner.
2. Create a uniquely named fictional company, then a job using its returned ID.
3. Browse/search the job and check that filters return the expected listing.
4. Authorize as the applicant and apply. Save the returned application ID/version.
5. Switch to the owner and shortlist that application using its current version.
6. Switch back to the applicant and retrieve their application. Verify the new
   status is visible. An inbox notification is optional and requires the full
   local Compose stack; it is outside the documented reduced public deployment.

## Permission and conflict checks

- An anonymous request should not create or edit a job.
- The applicant should not edit the owner's job or review the application.
- A second owner should not manage the first owner's company/job.
- Apply again without replaying the original idempotency key: the duplicate
  application should be rejected.
- Update a resource, then retry an edit with the old version: expect a conflict.
- Create a job twice with the same idempotency key and identical body: expect
  the same original job ID and an idempotency replay response.
- Walk `/v1/jobs/feed` with a small `limit`, passing each returned `next_after_id`
  as `after_id` and keeping filters unchanged. Check ordering and duplicates.

## Record what happened

For each useful observation, keep the date, environment (local/full stack or
reduced demo), route/action, expected behavior, actual status/result, reproducible
steps and an optional issue link. Report how many people actually completed the
walkthrough only after collecting those observations. Peer testing supports
usability/bug discovery; automated tests and load tests establish different facts.
