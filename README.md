# SahayakSHG – AI-Assisted SHG Management Platform

SahayakSHG is a digital platform designed to help Women's Self-Help Groups (SHGs) manage customer orders, quotations, work allocation, production tracking, quality inspection, earnings and payouts through a unified application.

The platform connects customers, SHG leaders and individual members, helping simplify day-to-day operations and improve work coordination. It also incorporates AI-assisted voice order entry and machine-learning-based order deadline-risk assessment.

## Overview

Self-Help Groups often manage bulk orders, member assignments, production progress and earnings through manual records and fragmented communication. SahayakSHG aims to bring these processes together into an accessible digital system.

The platform provides a unified workflow where customers request products, leaders manage orders and assign work, members track their tasks, and production quality and earnings are monitored through connected records.

## Key Features

### Customer Order Management
- Browse available products.
- Submit bulk-order requests.
- Specify quantity, customization and delivery requirements.
- Receive and review quotations.
- Accept or decline quotations.
- Track order progress.

### SHG Leader Management
- Manage customer and offline orders.
- Review order requirements.
- Generate and manage quotations.
- Manage members and work assignments.
- Monitor production progress.
- Manage quality inspection and payouts.

### Voice-Based Order Intake
- Capture order details through voice input where supported.
- Assist with extracting structured order information.
- Support regional-language interactions where speech services are available.
- Allow leaders to review and confirm orders.

### Work Allocation
- Assign production tasks to SHG members.
- Track individual targets and workload.
- Consider skills, availability and capacity.
- Manage deadlines and work distribution.

### Production Tracking
- Submit completed production quantities.
- Track assigned, completed and remaining quantities.
- Monitor order progress.
- Manage production submissions.

### Quality Inspection
- Record inspected quantities.
- Track accepted and rejected items.
- Use a shared weighted scorecard for workmanship (30%), order specification (25%), material/construction (20%), function/durability (15%), and cleanliness/packaging (10%).
- Rate each criterion from 1 to 5; a score of at least 80/100 with no criterion below 3 recommends meeting the standard. Leaders still decide accepted and rejected quantities separately.
- Manage rework.
- Maintain quality records linked to production submissions.

### AI-Assisted Pricing
- Ask Gemini for an advisory markup recommendation using entered unit costs, quantity, product context, and an optional buyer target.
- The final recommended unit price, profit, and margin are calculated by the deterministic backend pricing service.
- AI recommendations do not use live market data and require `GEMINI_API_KEY`; review the advice before applying or saving it.

### AI/ML Deadline Risk Assessment
- Assess potential order-delivery risks.
- Analyze production progress and remaining workload.
- Identify potential delays.
- Provide risk-based recommendations to the leader.

### Earnings and Payout Management
- Calculate earnings based on accepted production and approved rates.
- Track member-wise earnings.
- Manage payout approvals.
- Maintain payout history and status.

### Member Workspace
- View assigned orders.
- Track work targets.
- Submit production.
- View quality results.
- View personal earnings and payout status.

### Audio Work Summaries
- Provide audio summaries of assigned work and progress where supported.
- Support accessible interactions and regional-language speech capabilities where available.

## Workflow

Customer Product Browsing / Leader Order Entry  
↓  
Order Request  
↓  
Quotation and Pricing  
↓  
Customer Confirmation  
↓  
Work Allocation  
↓  
Member Production  
↓  
Quality Inspection  
↓  
Earnings Calculation  
↓  
Payout Management  
↓  
Order Completion

## Technology Stack

The application uses a full-stack architecture. The technologies listed below represent the intended stack; retain only the technologies actually implemented in the repository.

- **Frontend:** React, TypeScript, Vite
- **Styling:** Tailwind CSS
- **Backend:** Python, FastAPI
- **Database:** SQLite
- **Database ORM:** SQLAlchemy
- **AI Integration:** Google Gemini API (where integrated)
- **Machine Learning:** Python, Scikit-learn
- **Authentication:** JWT-based authentication (where implemented)
- **Version Control:** Git and GitHub

## System Modules

| Module | Description |
|---|---|
| Customer | Product browsing, order requests and quotation confirmation |
| Order Management | Customer and leader-created orders |
| Quotation | Pricing, cost breakdown and quotation management |
| Voice Intake | Voice-assisted order entry |
| Work Allocation | Member assignments and production targets |
| Production | Member-wise work progress and submissions |
| Quality | Inspection, accepted quantity and rework |
| AI/ML Risk Assessment | Order deadline-risk analysis |
| Earnings | Accepted production-based earnings calculation |
| Payouts | Payout approval and status tracking |
| Member Workspace | Personal work, quality and earnings information |

## AI and Machine Learning

The platform incorporates a machine-learning-based approach to assess potential order-delivery risks based on production progress, remaining quantities, deadlines and available workload information.

The system aims to assist SHG leaders in identifying orders that may require additional attention and making better work-distribution decisions.

Voice-assisted order intake and audio summaries are designed to improve accessibility and simplify order management for users.

## Security and Data Management

The platform is designed around role-based access for customers, leaders and SHG members.

- Role-specific application access.
- Protected application routes.
- Order and production record management.
- Member-specific work and earnings visibility.
- Validation of production submissions.
- Quality and payout approval workflows.

## Future Enhancements

- Expanded regional-language voice support.
- Offline data access and synchronization.
- Improved production allocation recommendations.
- Payment gateway integration.
- Customer delivery and logistics integrations.
- Enhanced ML-based workload and deadline analysis.

## Project Purpose

SahayakSHG aims to provide Women's Self-Help Groups with a more accessible and organized digital way to manage orders, coordinate work, monitor production and maintain transparent earnings records.

---

**SahayakSHG — Connecting orders, people and production through accessible digital technology.**
